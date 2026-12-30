export type TourPage='browse'|'installed'|'merge'|'favorites'|'settings'|'about';

type Translator=(value:string)=>string;
type TourStorage=Pick<Storage,'getItem'|'setItem'>;

interface Step{
  page:TourPage;
  selector:string;
  title:string;
  body:string;
  chapter:string;
  fallback?:string;
  fallbackBody?:string;
}
interface Box{
  x:number;
  y:number;
  width:number;
  height:number;
}

export const TOUR_KEY='wt-skin-studio:onboarding';
const previousUseKeys=['rows','app-language','sort','recentVehicles','pinnedVehicles','favoritePosts','skinStyle'];

export const TOUR_STEPS:readonly Step[]=[
  {
    page:'browse',selector:'#pick-vehicle',chapter:'Find a skin',title:'Start with a vehicle',
    body:'Choose a vehicle to see its WT Live skins. If War Thunder is already open, Use hangar follows the vehicle you select in game.',
  },
  {
    page:'browse',selector:'#skin-style-control',chapter:'Find a skin',title:'Narrow down the list',
    body:'Try Historical only or Hide anime. TarmacWT checks the titles and captions, then loads more results as you scroll.',
  },
  {
    page:'settings',selector:'#install-target',chapter:'Install a skin',title:'Keep Live and Dev separate',
    body:'Live is the default. Choose Dev Server only when you want new downloads in that version. This tour does not change it.',
  },
  {
    page:'installed',selector:'[data-nav="installed"]',chapter:'Install a skin',title:'Find what you just installed',
    body:'Recent installs and edits are at the top. Select the skins you want if you need to copy them to the other game version.',
  },
  {
    page:'browse',selector:'#cockpit-editor',fallback:'#pick-vehicle',chapter:'Make it your own',title:'Put a photo in the cockpit',
    body:'Open 3D cockpit, choose a photo and click a panel. Adjust the placement there and save a new skin.',
    fallbackBody:'Choose an aircraft first. Then look for 3D cockpit in Hangar to place a photo and save it as a new skin.',
  },
  {
    page:'merge',selector:'[data-nav="merge"]',chapter:'Make it your own',title:'Keep the exterior you like',
    body:'Pair a cockpit skin with an exterior for the same aircraft. Both picks appear below the lists. Create skin leaves the originals alone.',
  },
  {
    page:'browse',selector:'#release-notes-button',chapter:'Stay up to date',title:'See what changed',
    body:'Release notes are next to Settings. A small dot means there is a newer public release. You can replay this tour in Settings.',
  },
];

export function shouldShowOnboarding(storage:TourStorage|null):boolean{
  try{
    return !!storage&&storage.getItem(TOUR_KEY)===null&&previousUseKeys.every(key=>storage.getItem(key)===null);
  }catch{return false;}
}

function getStorage():TourStorage|null{
  try{return typeof window==='undefined'?null:window.localStorage;}
  catch{return null;}
}

const eligibleAtLoad=shouldShowOnboarding(getStorage());

const edge=14;
const gap=22;
const limit=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));

export function placeTourCard(viewport:{width:number;height:number},card:{width:number;height:number},anchor:Box|null){
  const maxX=Math.max(edge,viewport.width-card.width-edge);
  const maxY=Math.max(edge,viewport.height-card.height-edge);
  const center=()=>({x:limit((viewport.width-card.width)/2,edge,maxX),y:limit((viewport.height-card.height)/2,edge,maxY)});
  if(!anchor)return center();
  const values=[
    {x:anchor.x+(anchor.width-card.width)/2,y:anchor.y+anchor.height+gap},
    {x:anchor.x+anchor.width+gap,y:anchor.y+(anchor.height-card.height)/2},
    {x:anchor.x+(anchor.width-card.width)/2,y:anchor.y-card.height-gap},
    {x:anchor.x-card.width-gap,y:anchor.y+(anchor.height-card.height)/2},
  ];
  let best=center(), score=Infinity;
  for(const [priority,raw] of values.entries()){
    const x=limit(raw.x,edge,maxX), y=limit(raw.y,edge,maxY);
    const overlapX=Math.max(0,Math.min(anchor.x+anchor.width,x+card.width)-Math.max(anchor.x,x));
    const overlapY=Math.max(0,Math.min(anchor.y+anchor.height,y+card.height)-Math.max(anchor.y,y));
    const weight=overlapX*overlapY*10+Math.abs(x-raw.x)+Math.abs(y-raw.y)+priority;
    if(weight<score){score=weight;best={x,y};}
  }
  return best;
}

const pages:readonly TourPage[]=['browse','installed','merge','favorites','settings','about'];

function append<K extends keyof HTMLElementTagNameMap>(parent:HTMLElement,tag:K,className:string):HTMLElementTagNameMap[K]{
  const element=document.createElement(tag);
  element.className=className;
  parent.append(element);
  return element;
}

type RadiusPair=[number,number];

function cornerRadius(value:string, width:number,height:number,pad:number):RadiusPair{
  const [horizontal,vertical=horizontal]=value.split(/\s+/);
  const px=(token:string,size:number)=>{
    const amount=parseFloat(token)||0;
    return token.endsWith('%')?amount*size/100:amount;
  };
  return [px(horizontal,width)+pad,px(vertical,height)+pad];
}

export function fitTourFrame(target:Box,clip:Box,radii:readonly string[],pad=3){
  const maxX=clip.x+clip.width,maxY=clip.y+clip.height;
  const targetRight=target.x+target.width,targetBottom=target.y+target.height;
  if(targetRight<=clip.x||target.x>=maxX||targetBottom<=clip.y||target.y>=maxY)return null;
  const x=Math.max(clip.x,target.x-pad),y=Math.max(clip.y,target.y-pad);
  const right=Math.min(maxX,targetRight+pad),bottom=Math.min(maxY,targetBottom+pad);
  const width=right-x,height=bottom-y;
  if(width<=0||height<=0)return null;
  const clipped=[x>target.x-pad,y>target.y-pad,right<targetRight+pad,bottom<targetBottom+pad];
  const edges=[[0,1],[2,1],[2,3],[0,3]];
  const corners=edges.map(([a,b],index)=>{
    if(clipped[a]||clipped[b])return '0px';
    const [rx,ry]=cornerRadius(radii[index]||'0px',target.width,target.height,pad);
    return Math.min(width/2,rx)+'px '+Math.min(height/2,ry)+'px';
  });
  return {x,y,width,height,corners};
}

export function tourConnector(anchor:Box,card:Box):Box|null{
  const inset=3;
  const x0=Math.max(anchor.x+inset,card.x+inset),x1=Math.min(anchor.x+anchor.width-inset,card.x+card.width-inset);
  const y0=Math.max(anchor.y+inset,card.y+inset),y1=Math.min(anchor.y+anchor.height-inset,card.y+card.height-inset);
  if(x1>x0){
    const from=Math.min(anchor.y+anchor.height,card.y+card.height),to=Math.max(anchor.y,card.y);
    if(to-from>2*inset&&to-from<72)return {x:(x0+x1)/2,y:from+inset,width:1,height:to-from-2*inset};
  }
  if(y1>y0){
    const from=Math.min(anchor.x+anchor.width,card.x+card.width),to=Math.max(anchor.x,card.x);
    if(to-from>2*inset&&to-from<72)return {x:from+inset,y:(y0+y1)/2,width:to-from-2*inset,height:1};
  }
  return null;
}

function measurable(element:Element|null):element is Element{
  return Boolean(element?.getClientRects().length);
}

function anchorFor(step:Step){
  const primary=document.querySelector(step.selector);
  if(measurable(primary))return {element:primary,fallback:false};
  const alternative=step.fallback?document.querySelector(step.fallback):null;
  return {element:measurable(alternative)?alternative:null,fallback:!!alternative};
}

function visibleBox(element:Element|null){
  if(!measurable(element))return null;
  const r=element.getBoundingClientRect();
  const style=window.getComputedStyle?.(element);
  let left=0,top=0,right=window.innerWidth,bottom=window.innerHeight;
  for(let parent=element.parentElement;parent&&parent!==document.body;parent=parent.parentElement){
    const s=window.getComputedStyle?.(parent);
    if(!s)continue;
    const rect=parent.getBoundingClientRect();
    if(/^(auto|scroll|hidden|clip)$/.test(s.overflowX)){
      left=Math.max(left,rect.left+parent.clientLeft);
      right=Math.min(right,rect.left+parent.clientLeft+parent.clientWidth);
    }
    if(/^(auto|scroll|hidden|clip)$/.test(s.overflowY)){
      top=Math.max(top,rect.top+parent.clientTop);
      bottom=Math.min(bottom,rect.top+parent.clientTop+parent.clientHeight);
    }
  }
  return fitTourFrame({x:r.left,y:r.top,width:r.width,height:r.height},
    {x:left,y:top,width:right-left,height:bottom-top},
    style?[style.borderTopLeftRadius,style.borderTopRightRadius,style.borderBottomRightRadius,style.borderBottomLeftRadius]:[]);
}

export function installOnboarding({navigate,translate=(s)=>s}:{navigate:(page:TourPage)=>void;translate?:Translator}){
  let dialog:HTMLDialogElement|undefined;
  let attemptDone=false;
  let closeActive=()=>{};

  function open():boolean{
    if(dialog?.open||document.querySelector('dialog[open]'))return false;
    const previouslyFocused=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const currentPage=document.querySelector<HTMLElement>('[data-nav][aria-current="page"]')?.dataset.nav as TourPage|undefined;
    const storage=getStorage();
    const modal=append(document.body,'dialog','wt-tour');
    modal.setAttribute('aria-labelledby','wt-tour-title');
    modal.setAttribute('aria-describedby','wt-tour-body');
    const shade=append(modal,'div','wt-tour-shade');
    const highlight=append(modal,'div','wt-tour-highlight');
    const link=append(modal,'div','wt-tour-link');
    link.setAttribute('aria-hidden','true');
    shade.setAttribute('aria-hidden','true');
    highlight.setAttribute('aria-hidden','true');
    const card=append(modal,'section','wt-tour-card');
    const header=append(card,'div','wt-tour-header');
    const brand=append(header,'span','wt-tour-brand');
    const count=append(header,'span','wt-tour-count');
    const progress=append(card,'div','wt-tour-progress');
    progress.setAttribute('role','progressbar');
    progress.setAttribute('aria-label',translate('Tour progress'));
    progress.setAttribute('aria-valuemin','0');
    progress.setAttribute('aria-valuemax',String(TOUR_STEPS.length));
    const segments=TOUR_STEPS.map(()=>append(progress,'span',''));
    const title=append(card,'h2','wt-tour-title');
    title.id='wt-tour-title';
    const body=append(card,'p','wt-tour-body');
    body.id='wt-tour-body';
    const footer=append(card,'div','wt-tour-footer');
    const skip=append(footer,'button','wt-tour-skip');
    skip.type='button';
    skip.textContent=translate('Skip tour');
    const actions=append(footer,'div','wt-tour-actions');
    const back=append(actions,'button','wt-tour-back');
    back.type='button';
    back.textContent=translate('Back');
    const next=append(actions,'button','wt-tour-next');
    next.type='button';
    next.autofocus=true;
    let active=0, frame=0, ended=false, positioned=false;
    let motionTimer:ReturnType<typeof setTimeout>|undefined;
    const observe=typeof ResizeObserver==='undefined'?undefined:new ResizeObserver(queue);
    observe?.observe(card);

    function position(){
      frame=0;
      const item=TOUR_STEPS[active], target=anchorFor(item), anchor=visibleBox(target.element);
      const copy=translate(target.fallback&&item.fallbackBody?item.fallbackBody:item.body);
      if(body.textContent!==copy)body.textContent=copy;
      shade.hidden=!!anchor;
      highlight.hidden=!anchor;
      if(anchor){
        highlight.style.left=anchor.x+'px';
        highlight.style.top=anchor.y+'px';
        highlight.style.width=anchor.width+'px';
        highlight.style.height=anchor.height+'px';
        [highlight.style.borderTopLeftRadius,highlight.style.borderTopRightRadius,
          highlight.style.borderBottomRightRadius,highlight.style.borderBottomLeftRadius]=anchor.corners;
      }
      const dimensions=card.getBoundingClientRect();
      const result=placeTourCard({width:window.innerWidth,height:window.innerHeight},dimensions,anchor);
      card.style.left=result.x+'px';
      card.style.top=result.y+'px';
      const connector=anchor?tourConnector(anchor,{...result,width:dimensions.width,height:dimensions.height}):null;
      link.hidden=!connector;
      if(connector)Object.assign(link.style,{left:connector.x+'px',top:connector.y+'px',width:connector.width+'px',height:connector.height+'px'});
      modal.classList.add('wt-tour-positioned');
      positioned=true;
    }
    function queue(){
      if(!frame&&!ended)frame=window.requestAnimationFrame(position);
    }
    function step(index:number){
      const direction=index>=active?1:-1;
      const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if(!reduce){
        if(motionTimer)clearTimeout(motionTimer);
        modal.dataset.moving=positioned?'true':'false';
        motionTimer=setTimeout(()=>{modal.dataset.moving='false';},440);
      }
      active=index;
      const item=TOUR_STEPS[active];
      navigate(item.page);
      const target=anchorFor(item).element;
      target?.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'});
      observe?.disconnect();
      observe?.observe(card);
      if(target)observe?.observe(target);
      count.textContent=(active+1)+' / '+TOUR_STEPS.length;
      progress.setAttribute('aria-valuenow',String(active+1));
      progress.setAttribute('aria-valuetext',count.textContent);
      segments.forEach((segment,i)=>{segment.dataset.state=i===active?'current':i<active?'done':'next';});
      brand.textContent=translate(item.chapter);
      title.textContent=translate(item.title);
      back.hidden=!active;
      next.textContent=translate(active===TOUR_STEPS.length-1?'Done':'Next');
      position();
      queue();
      if(!reduce&&typeof card.animate==='function'){
        card.getAnimations?.().forEach(animation=>animation.cancel());
        card.animate([{opacity:.58,transform:'translate('+(-direction*5)+'px, 3px)'},{opacity:1,transform:'translate(0,0)'}],{duration:185,easing:'cubic-bezier(.2,.7,.25,1)'});
      }
      next.focus({preventScroll:true});
    }
    function cleanup(outcome:'done'|'skipped'){
      if(ended)return;
      ended=true;
      try{storage?.setItem(TOUR_KEY,outcome);}
      catch{}
      if(frame)window.cancelAnimationFrame(frame);
      if(motionTimer)clearTimeout(motionTimer);
      observe?.disconnect();
      window.removeEventListener('resize',queue);
      document.removeEventListener('scroll',queue,true);
      if(modal.open)modal.close();
      modal.remove();
      dialog=undefined;
      closeActive=()=>{};
      if(currentPage&&pages.includes(currentPage))navigate(currentPage);
      if(previouslyFocused?.isConnected)previouslyFocused.focus({preventScroll:true});
    }
    skip.onclick=()=>cleanup('skipped');
    back.onclick=()=>step(Math.max(active-1,0));
    const advance=()=>active===TOUR_STEPS.length-1?cleanup('done'):step(active+1);
    next.onclick=advance;
    modal.addEventListener('keydown',event=>{
      if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
      if(event.key==='ArrowRight'){event.preventDefault();advance();}
      if(event.key==='ArrowLeft'&&active>0){event.preventDefault();step(active-1);}
    });
    modal.addEventListener('cancel',event=>{
      event.preventDefault();
      cleanup('skipped');
    });
    modal.addEventListener('close',()=>cleanup('skipped'));
    try{modal.showModal();}
    catch{observe?.disconnect();modal.remove();return false;}
    dialog=modal;
    closeActive=()=>cleanup('skipped');
    try{storage?.setItem(TOUR_KEY,'shown');}
    catch{}
    window.addEventListener('resize',queue);
    document.addEventListener('scroll',queue,true);
    step(0);
    return true;
  }
  return {
    maybeStart(){
      if(attemptDone||!eligibleAtLoad)return false;
      attemptDone=true;
      const storage=getStorage();
      try{
        if(!storage||storage.getItem(TOUR_KEY)!==null)return false;
      }catch{return false;}
      return open();
    },
    replay:open,
    dismiss(){closeActive();},
  };
}
