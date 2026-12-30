// Only upgrade known WT Live thumbnails. Keep local artwork and other hosts intact.
export function fullImage(src:string){
  return src.replace(/^(https:\/\/cdn-live\.warthunder\.com\/uploads\/(?:[\da-f]+\/)*[\da-f]+)_lq(\/[^/]+)$/i,'$1$2');
}

export function previewIndex(index:number,length:number){
  return length>0?((index%length)+length)%length:0;
}

export function loadPreview(art:HTMLImageElement,src:string,onFailure:()=>void){
  const high=fullImage(src);
  art.onerror=()=>{
    if(high!==src&&art.getAttribute('src')===high){
      art.src=src;
      return;
    }
    onFailure();
  };
  art.src=high;
}

type Controls={
  button:(name:string,label:string,step:()=>void,cls:string,only:boolean)=>HTMLButtonElement;
  translate:(s:string)=>string;
  enlarge:(gallery:Gallery,origin:HTMLElement)=>void;
};
export type Gallery={
  element:HTMLElement;
  images:string[];
  title:string;
  index:number;
  select:(index:number)=>void;
};

export function makeGallery(title:string,images:string[],initial:number,controls:Controls,onSelect?:(n:number)=>void):Gallery{
  const {button,translate}=controls;
  const figure=document.createElement('figure');
  figure.className='detail-gallery';
  const stage=document.createElement('div');
  stage.className='detail-stage';
  const zoom=document.createElement('button');
  zoom.type='button';
  zoom.className='gallery-zoom';
  zoom.setAttribute('aria-label',translate('Enlarge preview')+' · '+title);
  zoom.onclick=()=>controls.enlarge(gallery,zoom);
  stage.append(zoom);
  figure.append(stage);
  const count=document.createElement('span');
  count.className='gallery-count';
  count.setAttribute('aria-live','polite');
  const strip=document.createElement('div');
  strip.className='filmstrip';
  const gallery:Gallery={element:figure,images,title,index:0,select};
  if(images.length>1){
    const row=document.createElement('figcaption');
    row.className='gallery-controls';
    row.append(button('arrowLeft','Previous image',()=>select(gallery.index-1),'ghost',true),strip,
      count,button('arrowRight','Next image',()=>select(gallery.index+1),'ghost',true));
    images.forEach((url,i)=>{
      const thumb=document.createElement('button');
      thumb.type='button';
      thumb.setAttribute('aria-label',translate('Show image')+' '+(i+1));
      const image=new Image();
      image.alt='';
      image.loading='lazy';
      image.onerror=()=>thumb.textContent=String(i+1);
      image.src=url;
      thumb.append(image);
      thumb.onclick=()=>select(i);
      strip.append(thumb);
    });
    figure.append(row);
  }
  function select(index:number){
    const at=previewIndex(index,images.length);
    gallery.index=at;
    onSelect?.(at);
    const art=new Image();
    art.className='preview';
    art.alt=title+' · '+(at+1);
    art.decoding='async';
    zoom.disabled=true;
    zoom.replaceChildren(art);
    let quick:HTMLImageElement|undefined;
    if(fullImage(images[at])!==images[at]){
      quick=new Image();
      quick.className='preview';
      quick.alt='';
      quick.onload=()=>{if(quick?.parentNode===zoom)zoom.disabled=false;};
      quick.onerror=()=>quick?.remove();
      quick.src=images[at];
      zoom.prepend(quick);
    }
    art.onload=()=>{
      if(art.parentNode!==zoom)return;
      quick?.remove();
      zoom.disabled=false;
    };
    loadPreview(art,images[at],()=>{
      if(art.parentNode===zoom)zoom.textContent=translate('Image unavailable.');
    });
    count.textContent=(at+1)+' / '+images.length;
    Array.from(strip.children).forEach((item,i)=>item.setAttribute('aria-pressed',String(i===at)));
    requestAnimationFrame(()=>{
      const active=strip.children[at] as HTMLElement|undefined;
      if(active&&strip.isConnected&&gallery.index===at)
        strip.scrollLeft=active.offsetLeft-(strip.clientWidth-active.offsetWidth)/2;
    });
  }
  select(initial);
  return gallery;
}
