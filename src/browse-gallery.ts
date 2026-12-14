export function galleryScrollOffset(scroller:HTMLElement,node:HTMLElement) {
  return node.getBoundingClientRect().top-scroller.getBoundingClientRect().top;
}

export function restoreGalleryOffset(scroller:HTMLElement,node:HTMLElement,offset:number) {
  const difference=galleryScrollOffset(scroller,node)-offset;
  if(Math.abs(difference)>.5)scroller.scrollTop+=difference;
}

export function reconcileGallery<T>(
  target:HTMLElement,items:readonly T[],keyOf:(item:T)=>string,
  make:(item:T,index:number)=>HTMLElement,update:(card:HTMLElement,item:T)=>void,scroller?:HTMLElement|null,
) {
  const old=Array.from(target.children) as HTMLElement[];
  const byKey=new Map(old.filter(node=>node.dataset.galleryKey!==undefined).map(node=>[node.dataset.galleryKey!,node]));
  const keys=new Set(items.map(keyOf));
  const active=target.ownerDocument.activeElement;
  const scrollport=scroller?.getBoundingClientRect();
  const visible=(node:HTMLElement)=>{
    if(!scrollport)return false;
    if(!node.dataset.galleryKey||!keys.has(node.dataset.galleryKey))return false;
    const rect=node.getBoundingClientRect();
    return rect.bottom>scrollport.top&&rect.top<scrollport.bottom;
  };
  const focused=active?.closest<HTMLElement>('[data-gallery-key]');
  const anchor=focused?.parentElement===target&&visible(focused)?focused:old.find(visible);
  const offset=anchor&&scroller?galleryScrollOffset(scroller,anchor):0;
  for(const node of old){
    if(node.dataset.galleryKey===undefined||!keys.has(node.dataset.galleryKey))node.remove();
  }
  let cursor=target.firstElementChild;
  const inserted=new Set<string>();
  for(const [index,item] of items.entries()){
    const key=keyOf(item);
    if(inserted.has(key))continue;
    inserted.add(key);
    const existing=byKey.get(key);
    const card=existing??make(item,index);
    if(!existing)card.dataset.galleryKey=key;
    else update(card,item);
    if(card!==cursor){
      const stateful=target as HTMLElement&{moveBefore?:(node:Node,before:Node|null)=>void};
      if(existing&&typeof stateful.moveBefore==='function')stateful.moveBefore(card,cursor);
      else target.insertBefore(card,cursor);
    }
    cursor=card.nextElementSibling;
  }
  if(active instanceof HTMLElement&&active.isConnected&&target.contains(active)&&target.ownerDocument.activeElement!==active){
    active.focus({preventScroll:true});
  }
  if(anchor&&scroller)restoreGalleryOffset(scroller,anchor,offset);
}
