import './style.css';
import { Channel, invoke } from '@tauri-apps/api/core';
import { open, confirm } from '@tauri-apps/plugin-dialog';
import { playSound, soundEnabled, setSoundEnabled } from './sound';
import { getCurrentWebview } from '@tauri-apps/api/webview';

import {type Vehicle, artUrl, classUrl, filterVehicles, flagUrl, nationName, nations, recordVehicle, vehicleCategories, vehicleHistory} from './vehicle-picker';
type Post={post_id:string; lang_group:number; title:string; creator:string; thumbnail_url:string; images:string[]; download_count:number; likes:number; publication_date:string; post_url:string; download_url:string; file_name:string; file_size:number; description:string; pbr_ready:boolean};
type Settings={game:string; skins:string; favorites?:string[]; userskinsError?:string};
type Installed={id:string; title:string; kind:string; size:number};
type Progress={stage:string; received:number; total:number};
type Hangar={online:boolean;slug?:string|null;source?:'indicators'|'web'|null};
type Page='browse'|'installed'|'favorites'|'settings'|'about';
const q=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const qs=(selector:string)=>document.querySelectorAll<HTMLButtonElement>(selector);
const text=(id:string,v:string)=>{q(id).textContent=v;};
const el=<K extends keyof HTMLElementTagNameMap>(tag:K, cls='', content='')=>{
  const n=document.createElement(tag); n.className=cls; n.textContent=content; return n;
};
const btn=(label:string,action:()=>void,cls='ghost')=>{
  const b=el('button',cls,label); b.type='button'; b.onclick=action; return b;
};
const svg='http://www.w3.org/2000/svg';
function glyph(name:string){
  const icon=document.createElementNS(svg,'svg');
  icon.classList.add('icon');icon.setAttribute('aria-hidden','true');icon.setAttribute('focusable','false');icon.setAttribute('viewBox','0 0 24 24');
  const use=document.createElementNS(svg,'use');use.setAttribute('href','#icon-'+name);icon.append(use);
  return icon;
}
function iconButton(name:string,label:string,action:()=>void,cls='ghost',only=false){
  const b=btn(only?'':label,action,cls);
  b.prepend(glyph(name));
  b.title=label;b.setAttribute('aria-label',label);
  return b;
}
document.querySelectorAll<HTMLElement>('[data-icon]').forEach(n=>{
  if(n.dataset.icon)n.replaceWith(glyph(n.dataset.icon));
});
const id=()=>crypto.randomUUID();
const api=<T>(cmd:string,args:Record<string,unknown>={},requestId=id(),onEvent?:Channel<Progress>)=>(onEvent?invoke<T>('request_progress',{id:requestId,cmd,args,onEvent}):invoke<T>('request',{id:requestId,cmd,args}));
const readLocal=<T>(k:string,fallback:T):T=>{try{return JSON.parse(localStorage.getItem(k)??'null')??fallback;}catch{return fallback;}};
const persistence=(k:string,v:unknown)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch{/* optional cache */}};
const escapeError=(e:unknown)=>e instanceof Error?e.message:String(e);
const fmt=(n:number)=>n>=1e9?(n/1e9).toFixed(1)+' GB':n>=1e6?(n/1e6).toFixed(1)+' MB':n>=1000?(n/1e3).toFixed(1)+' KB':n+' B';
const installationLog:string[]=[];
let view:Page='browse', vehicleMode:'auto'|'manual'|'all'='auto', vehicle:Vehicle|undefined;
let pickerCategory='',pickerNation='',pickerLimit=24,pickerLoading=false,pickerFailure='';
let recentVehicles=vehicleHistory(readLocal('recentVehicles',[]),8);
let pinnedVehicles=vehicleHistory(readLocal('pinnedVehicles',[]),3300);
let vehicles:Vehicle[]=[], catalogOp:Promise<Vehicle[]>|undefined;
let posts:Post[]=[], selectedPage=0, generation=0, feedLoading=false, hasMore=false, pbr=false;
let game:Settings={game:'',skins:''}, hangar:Hangar={online:false}, polling=false;
let installed:Installed[]=[], installedMap:Record<string,string[]>={};
let favorites=new Set<string>();
let favoritePosts=readLocal<Record<string,Post>>('favoritePosts',{});
let downloading=new Map<string,string>();
const transfers=new Map<string,Progress>();
const pendingDeletes=new Set<string>();
let logTimer=0;
const sort=q<HTMLSelectElement>('sort');
const query=q<HTMLInputElement>('query');
sort.value=readLocal('sort','downloads');
if(!sort.value)sort.value='downloads';

function log(s:string){
  installationLog.unshift(new Date().toLocaleTimeString()+'  '+s);
  text('event-log',installationLog.slice(0,40).join('\n'));
  text('footer-state',s);
  window.clearTimeout(logTimer);
  logTimer=window.setTimeout(()=>text('footer-state',game.skins||'Choose your War Thunder installation in Settings'),9700);
}
function toast(title:string,message:string,bad=false,ttl=4700):HTMLElement{
  const t=el('div','toast'+(bad?' bad':''));
  t.append(el('b','',title),el('small','',message)); q('toasts').append(t);
  if(ttl)window.setTimeout(()=>t.remove(),ttl);
  return t;
}
function error(title:string,e:unknown){const message=escapeError(e);log(title+': '+message);toast(title,message,true,8000);}
const desktop=Boolean((window as Window & {__TAURI_INTERNALS__?:unknown}).__TAURI_INTERNALS__);

function showPage(p:Page){
  view=p;
  for(const name of ['browse','installed','favorites','settings','about'])q(name).hidden=name!==p;
  qs('[data-nav]').forEach(x=>{x.classList.toggle('selected',x.dataset.nav===p); if(x.dataset.nav===p)x.setAttribute('aria-current','page');else x.removeAttribute('aria-current');});
  document.querySelector('main')?.scrollTo(0,0);
  if(p==='installed')void refreshInstalled();
  if(p==='favorites')renderFavorites();
}
function progressParts(p:Progress){
  const progress=p.total>0&&p.stage==='Downloading';
  const percent=progress?Math.max(0,Math.min(100,Math.round(p.received/p.total*100))):null;
  const bytes=p.stage==='Downloading'&&p.received>0?(p.total>0?fmt(p.received)+' / '+fmt(p.total):fmt(p.received)):'';
  return {percent,bytes};
}
function paintTransfer(root:HTMLElement,state?:Progress){
  root.hidden=!state;
  if(!state)return;
  const {percent,bytes}=progressParts(state);
  root.querySelector('.transfer-stage')!.textContent=state.stage;
  root.querySelector('.transfer-meta')!.textContent=percent===null?bytes:percent+'%';
  const bar=root.querySelector('progress')!;
  bar.setAttribute('aria-label',state.stage);
  if(percent===null){
    bar.removeAttribute('value');
    if(bytes)bar.setAttribute('aria-valuetext',bytes);
    else bar.removeAttribute('aria-valuetext');
  }else{
    bar.max=state.total;
    bar.value=Math.max(0,Math.min(state.total,state.received));
    if(bytes)bar.setAttribute('aria-valuetext',percent+'%, '+bytes);
    else bar.removeAttribute('aria-valuetext');
  }
  root.title=bytes;
}
function makeTransfer(key:string, extra=''){
  const root=el('div','transfer '+extra);
  root.dataset.transfer=key;
  root.setAttribute('aria-live','off');
  const top=el('div','transfer-top');top.append(el('span','transfer-stage'),el('span','transfer-meta'));
  const bar=el('progress','progress-track');bar.setAttribute('aria-label','Download progress');
  root.append(top,bar);
  paintTransfer(root,transfers.get(key));
  return root;
}
function updateTransfer(key:string, state?:Progress){
  if(state)transfers.set(key,state);else transfers.delete(key);
  for(const node of document.querySelectorAll<HTMLElement>('[data-transfer]')){
    if(node.dataset.transfer===key)paintTransfer(node,state);
  }
}
function applySettings(s:Settings){
  game=s;
  text('game-path',game.game||'No game folder detected.');
  text('skins-path',game.userskinsError||(game.skins?'UserSkins: '+game.skins:'Select your War Thunder installation to enable installs.'));
  if(s.favorites)favorites=new Set(s.favorites);
  text('footer-state',game.userskinsError||(game.skins?'UserSkins ready':'Choose your War Thunder installation in Settings'));
  if(game.userskinsError){
    log(game.userskinsError);
    toast('UserSkins unavailable',game.userskinsError,true,8000);
  }
}

function drawConnection(){
  q('rail-dot').classList.toggle('online',hangar.online);
  text('rail-status',hangar.slug?'Vehicle reported':hangar.online?'No vehicle reported':'Game offline');
}
function drawVehicle(){
  text('vehicle-mode',vehicleMode==='manual'?'MANUAL SELECTION':vehicleMode==='all'?'UNFILTERED FEED':hangar.slug?(vehicle?'AUTO DETECTED':'VEHICLE NOT IN CATALOG'):'AUTO DETECT');
  text('vehicle-title',vehicle?.name??(vehicleMode==='all'?'All vehicles':'Your hangar'));
  text('vehicle-caption',vehicle?[nationName(vehicle.country),categoryLabel(vehicle.vehicle_type),vehicle.vehicle_class.replaceAll('_',' ')].filter(Boolean).join(' · ')||'Community skins for the selected vehicle':vehicleMode==='all'?'Browse WT Live without a vehicle filter.':hangar.slug?'War Thunder reported '+hangar.slug+'. Choose the matching vehicle if needed.':hangar.online?'War Thunder is running, but it did not report a vehicle. Select it below.':'Launch War Thunder or choose a vehicle manually.');
  const badges=q('hero-badges'), badgeKey=vehicle?.slug??'';
  if(badges.dataset.slug!==badgeKey){
    badges.dataset.slug=badgeKey;badges.replaceChildren();
    if(vehicle)badges.append(vehicleClassIcon(vehicle.vehicle_type,vehicle.vehicle_class),vehicleFlag(vehicle.country));
  }
  drawQuickVehicles();
  const pin=q<HTMLButtonElement>('pin-vehicle');
  pin.hidden=!vehicle;
  if(vehicle)labelVehiclePin(pin,vehicle);
  const stage=q('hero-render');
  const slug=vehicle?.slug;
  const source=slug??'';
  if(stage.dataset.source!==source){
    stage.dataset.source=source;
    stage.querySelectorAll('img').forEach(old=>{
      old.classList.add('hero-exit');
      window.setTimeout(()=>old.remove(),210);
    });
    if(slug){
      const base='https://static.encyclopedia.warthunder.com/';
      const asset=encodeURIComponent(slug)+'.png';
      // Gaijin's large B-29 render already hits both horizontal image edges.
      const options=slug==='b-29'?['slots','images']:['images','slots'];
      const load=(i:number)=>{
        if(stage.dataset.source!==source||i>=options.length)return;
        const art=new Image();
        art.className='hero-vehicle';
        art.alt='';
        art.decoding='async';
        art.onload=()=>{if(stage.dataset.source===source)stage.append(art);};
        art.onerror=()=>load(i+1);
        art.src=base+options[i]+'/'+asset;
      };
      load(0);
    }
  }
  q('auto').hidden=vehicleMode==='auto';
  q('all').hidden=vehicleMode==='all';
  drawConnection();
}
async function loadCatalog(force=false){
  if(vehicles.length&&!force)return vehicles;
  if(catalogOp)return catalogOp;
  catalogOp=api<Vehicle[]>('catalog',{force});
  try {vehicles=await catalogOp;return vehicles;}
  finally{catalogOp=undefined;}
}
function matchVehicle(s:string,list:Vehicle[]){
  const k=s.toLowerCase(),exact=list.find(v=>v.slug.toLowerCase()===k);
  if(exact)return exact;
  const found=list.filter(v=>v.slug.toLowerCase().endsWith('_'+k)||k.endsWith('_'+v.slug.toLowerCase()));
  return found.length===1?found[0]:undefined;
}
async function poll(manual=false){
  if(polling||!desktop)return;
  polling=true;
  const previous=vehicle?.slug, previousHangar=hangar;
  if(manual)text('feed-state','Checking War Thunder for a vehicle.');
  try {
    hangar=await api<Hangar>('hangar');
    if(vehicleMode==='auto'){
      if(hangar.slug&&(manual||!vehicle||previousHangar.slug!==hangar.slug)){
        vehicle=undefined;
        try {
          const slug=hangar.slug;
          const list=await loadCatalog();
          if(vehicleMode==='auto'&&hangar.slug===slug){
            vehicle=matchVehicle(slug,list);
            if(vehicle)rememberVehicle(vehicle);
          }
        } catch(e) {if(manual)error('Vehicle catalog unavailable',e);}
      }else if(!hangar.slug)vehicle=undefined;
      if(vehicleMode==='auto'&&(vehicle?.slug!==previous||previousHangar.online!==hangar.online||previousHangar.slug!==hangar.slug||manual))void refreshFeed();
    }
    drawVehicle();
  }catch(e){if(manual)error('Hangar check failed',e);}
  finally{polling=false;}
}
function categoryLabel(type:string){return vehicleCategories.find(([key])=>key===type)?.[1]??type;}
function wikiImage(url:string,cls:string){
  const img=el('img',cls);img.alt='';img.decoding='async';img.referrerPolicy='no-referrer';
  if(url){img.src=url;img.onerror=()=>{img.hidden=true;};}else img.hidden=true;
  return img;
}
function vehicleFlag(country:string){return wikiImage(flagUrl(country),'wt-nation');}
function vehicleClassIcon(type:string,role=''){return wikiImage(classUrl(type,role),'wt-class');}
function rememberVehicle(v:Vehicle){
  if(recentVehicles[0]?.slug===v.slug)return;
  recentVehicles=recordVehicle(recentVehicles,v);
  persistence('recentVehicles',recentVehicles);
}
function labelVehiclePin(button:HTMLButtonElement,v:Vehicle){
  const on=pinnedVehicles.some(x=>x.slug===v.slug),label=(on?'Unpin ':'Pin ')+v.name;
  button.setAttribute('aria-pressed',String(on));button.setAttribute('aria-label',label);button.title=label;
}
function toggleVehiclePin(v:Vehicle){
  pinnedVehicles=pinnedVehicles.some(x=>x.slug===v.slug)?pinnedVehicles.filter(x=>x.slug!==v.slug):recordVehicle(pinnedVehicles,v,3300);
  persistence('pinnedVehicles',pinnedVehicles);
  drawVehicle();
}
function drawQuickVehicles(){
  const strip=q('quick-vehicles'),visible=vehicleMode==='auto'&&!vehicle;
  strip.hidden=!visible;
  if(!visible)return;
  const pinned=new Set(pinnedVehicles.map(v=>v.slug));
  const picks=[...pinnedVehicles,...recentVehicles.filter(v=>!pinned.has(v.slug))].slice(0,5);
  strip.hidden=!picks.length;
  const key=picks.map(v=>v.slug+':'+pinned.has(v.slug)).join('|');
  if(strip.dataset.key===key)return;
  strip.dataset.key=key;
  const chips=el('div','quick-vehicle-chips');
  for(const v of picks){
    const button=btn('',()=>activateVehicle(v),'ghost quick-vehicle');
    button.title=v.name+' / '+nationName(v.country);
    button.append(vehicleFlag(v.country),vehicleClassIcon(v.vehicle_type,v.vehicle_class),el('span','',v.name));
    if(pinned.has(v.slug))button.append(glyph('pin'));
    chips.append(button);
  }
  strip.replaceChildren(el('span','quick-vehicle-label','Pinned & recent'),chips);
}
function activateVehicle(v?:Vehicle,mode:typeof vehicleMode='manual'){
  vehicle=v; vehicleMode=mode;
  if(v)rememberVehicle(v);
  drawVehicle(); void refreshFeed();
}
const searchValue=()=>q<HTMLInputElement>('vehicle-query').value;
async function pickVehicle(){
  const dialog=q<HTMLDialogElement>('vehicle-dialog'),input=q<HTMLInputElement>('vehicle-query');
  if(dialog.open)return;
  pickerCategory='';pickerNation='';pickerLimit=24;pickerLoading=!vehicles.length;pickerFailure='';
  input.value='';q<HTMLSelectElement>('vehicle-nation').value='';
  dialog.showModal();drawPicker();input.focus();
  try{await loadCatalog();}catch(e){pickerFailure=escapeError(e);}
  finally{pickerLoading=false;if(dialog.open)drawPicker();}
}
function chooseFromPicker(v:Vehicle){
  q<HTMLDialogElement>('vehicle-dialog').close();
  activateVehicle(vehicles.find(x=>x.slug===v.slug)??v);
}
function renderVehicleRow(v:Vehicle,withPreview:boolean){
  const row=el('div','vehicle-result');
  const select=btn('',()=>chooseFromPicker(v),'vehicle-select');
  select.setAttribute('aria-label',v.name+' / '+nationName(v.country)+' / '+categoryLabel(v.vehicle_type));
  if(withPreview){
    const art=el('span','vehicle-preview');
    art.append(vehicleClassIcon(v.vehicle_type,v.vehicle_class));
    const url=artUrl(v.slug);
    if(url){
      const thumb=el('img','vehicle-thumb');thumb.alt='';thumb.decoding='async';thumb.loading='lazy';thumb.referrerPolicy='no-referrer';
      thumb.onload=()=>art.classList.add('loaded');thumb.onerror=()=>thumb.remove();thumb.src=url;art.append(thumb);
    }
    select.append(art);
  }
  const desc=el('span','vehicle-ident');
  desc.append(el('strong','vehicle-name',v.name));
  const meta=el('span','vehicle-meta');meta.append(vehicleFlag(v.country),el('span','',nationName(v.country)||'Unknown nation'),vehicleClassIcon(v.vehicle_type,v.vehicle_class),el('span','',categoryLabel(v.vehicle_type)));
  desc.append(meta);select.append(desc,el('span','vehicle-count',v.skin_count.toLocaleString()+(v.skin_count===1?' skin':' skins')));
  const pin=iconButton('pin','Pin vehicle',()=>{
    toggleVehiclePin(v);drawPicker(true);
    const next=[...document.querySelectorAll<HTMLButtonElement>('.vehicle-pin')].find(x=>x.dataset.slug===v.slug);
    (next??q<HTMLInputElement>('vehicle-query')).focus({preventScroll:true});
  },'ghost vehicle-pin',true);
  pin.dataset.slug=v.slug;labelVehiclePin(pin,v);
  row.append(select,pin);
  return row;
}
function drawPicker(preserveScroll=false){
  const target=q('vehicle-results'),scroll=preserveScroll?target.scrollTop:0;
  const query=searchValue().trim(),withPreview=/[\p{L}\p{N}]/u.test(query);
  const tabs=q('vehicle-categories');
  for(const button of tabs.querySelectorAll<HTMLButtonElement>('[data-category]')){
    button.setAttribute('aria-pressed',String(button.dataset.category===pickerCategory));
  }
  const content=document.createDocumentFragment();
  function group(label:string,list:Vehicle[],preview=false){
    if(!list.length)return;
    const block=el('section','vehicle-group');
    block.append(el('h3','vehicle-group-label',label),...list.map(v=>renderVehicleRow(v,preview)));
    content.append(block);
  }
  if(!query&&!pickerCategory&&!pickerNation){
    const seen=new Set(pinnedVehicles.map(v=>v.slug));
    group('Pinned',pinnedVehicles);
    group('Recent',recentVehicles.filter(v=>!seen.has(v.slug)));
  }
  if(pickerLoading){
    text('catalog-state','Loading WT Live catalog...');
  }else if(pickerFailure){
    text('catalog-state','WT Live catalog unavailable. Saved vehicles are still shown.');
    content.append(btn('Retry catalog',()=>{q<HTMLDialogElement>('vehicle-dialog').close();void pickVehicle();}));
  }else{
    const items=filterVehicles(vehicles,query,pickerCategory,pickerNation);
    const count=Math.min(items.length,pickerLimit),showMatches=Boolean(query||pickerCategory||pickerNation);
    text('catalog-state',showMatches?(items.length?items.length.toLocaleString()+(items.length===1?' vehicle':' vehicles'):'No vehicles found.'):'Search by vehicle name or select a type or nation.');
    if(showMatches){
      group('Results',items.slice(0,count),withPreview);
      if(items.length>count)content.append(btn('Show more vehicles',()=>{
        pickerLimit+=24;drawPicker(true);
        q('vehicle-results').querySelectorAll<HTMLButtonElement>('.vehicle-select')[count]?.focus();
      },'ghost picker-more'));
    }
  }
  target.replaceChildren(content);target.scrollTop=scroll;
}
function setupVehiclePicker(){
  const tabs=q('vehicle-categories'),nationsInput=q<HTMLSelectElement>('vehicle-nation');
  for(const [key,label] of vehicleCategories){
    const button=btn(label,()=>{pickerCategory=key;pickerLimit=24;drawPicker();},'ghost category-button');
    button.dataset.category=key;button.setAttribute('aria-pressed',String(!key));
    if(key)button.prepend(vehicleClassIcon(key));tabs.append(button);
  }
  for(const [key,label] of Object.entries(nations).sort((a,b)=>a[1].localeCompare(b[1]))){
    const option=el('option','',label);option.value=key;nationsInput.append(option);
  }
  nationsInput.onchange=()=>{pickerNation=nationsInput.value;pickerLimit=24;drawPicker();};
  const input=q<HTMLInputElement>('vehicle-query');
  let delay=0;
  input.oninput=()=>{
    window.clearTimeout(delay);
    pickerLimit=24;delay=window.setTimeout(()=>drawPicker(),input.value.trim()?160:0);
  };
  input.onkeydown=e=>{
    if(e.key==='ArrowDown'){e.preventDefault();q('vehicle-results').querySelector<HTMLButtonElement>('.vehicle-select')?.focus();}
    if(e.key==='Enter'&&searchValue().trim()){
      e.preventDefault();window.clearTimeout(delay);drawPicker();
      q('vehicle-results').querySelector<HTMLButtonElement>('.vehicle-select')?.focus();
    }
  };
}
function refreshFeed(){
  generation++; posts=[]; selectedPage=0; feedLoading=false; hasMore=false;
  q('more').hidden=true;
  if(!desktop){text('feed-state','Layout preview only. Launch the desktop app to connect to the backend.');q('grid').replaceChildren();return;}
  if(vehicleMode!=='all'&&!vehicle){
    text('feed-state',hangar.slug?'The current vehicle is not loaded yet. Choose it from the catalog or refresh.':hangar.online?'No vehicle ID from War Thunder. Use Choose vehicle to find aircraft, helicopters, ground vehicles or ships.':'Choose a vehicle or open War Thunder to load its skins.');
    q('grid').replaceChildren();return;
  }
  return getFeed(false);
}
async function getFeed(append:boolean){
  if(feedLoading)return;
  const current=generation;
  const page=append?selectedPage+1:0;
  feedLoading=true; q<HTMLButtonElement>('more').disabled=true;
  if(!append){text('feed-state','');q('grid').replaceChildren(...Array.from({length:8},()=>el('div','placeholder')));}
  try{
    const reply=await api<{posts:Post[];hasMore:boolean}>('feed',{slug:vehicle?.slug??'',query:query.value,sort:sort.value,page});
    if(current!==generation)return;
    const known=new Set(posts.map(p=>p.post_url));
    posts=posts.concat(reply.posts.filter(p=>!known.has(p.post_url))); hasMore=reply.hasMore;selectedPage=page;
    for(const p of posts)if(favorites.has(p.post_url))favoritePosts[p.post_url]=p;
    persistence('favoritePosts',favoritePosts);
    drawFeed(!append);log('Loaded '+posts.length.toLocaleString()+' skins from WT Live');
  }catch(e){
    if(current!==generation)return;
    if(!append)q('grid').replaceChildren();
    text('feed-state',escapeError(e));log('WT Live: '+escapeError(e));
  }finally{
    if(current===generation){feedLoading=false;q<HTMLButtonElement>('more').disabled=false;q('more').hidden=!hasMore;}
  }
}
function toggledFavorite(p:Post){
  if(favorites.has(p.post_url)){favorites.delete(p.post_url);delete favoritePosts[p.post_url];}
  else { favorites.add(p.post_url);favoritePosts[p.post_url]=p; }
  persistence('favoritePosts',favoritePosts);
  void api('favorites',{urls:[...favorites]}).catch(e=>error('Favorite could not be saved',e));
  if(view==='favorites')renderFavorites();else drawFeed();
}
function image(src:string,cls=''){const img=el('img',cls);img.src=src;img.alt='';img.onerror=()=>img.remove();return img;}
function localMatches(p:Post){
  const files=installedMap[p.post_url]??[];
  const normal=(s:string)=>s.toLowerCase().replace(/[\s_-]+/g,'');
  const keys=[normal(p.title),normal(p.file_name.replace(/\.zip$/i,''))].filter(Boolean);
  if(files.length)return files;
  const exact=installed.filter(s=>keys.includes(normal(s.title)));
  return exact.length===1?[exact[0].id]:[];
}
function card(p:Post){
  const c=el('article','card');
  const thumb=btn('',()=>details(p),'thumb');
  thumb.setAttribute('aria-label','View '+p.title);
  thumb.append(glyph('image'),el('span','','No preview'));
  if(p.thumbnail_url){const i=image(p.thumbnail_url);i.loading='lazy';thumb.append(i);}
  const favorite=favorites.has(p.post_url);
  const star=iconButton('star',favorite?'Remove favorite':'Add favorite',()=>toggledFavorite(p),'star'+(favorite?' active':''),true);
  star.setAttribute('aria-label',favorite?'Remove favorite':'Add favorite');star.setAttribute('aria-pressed',String(favorite));
  const body=el('div','card-body'), t=el('div');
  const title=btn(p.title,()=>details(p),'card-title');title.title=p.title;
  const meta=[p.creator,p.file_size?fmt(p.file_size):'',p.pbr_ready?'PBR':''].filter(Boolean).join(' · ');
  t.append(title,el('div','meta',meta));body.append(t);
  const local=localMatches(p);
  const actions=el('div','card-actions');
  const d=iconButton(local.length?'refresh':'download',local.length?'Re-download and install':'Download and install',()=>void installOnline(p),local.length?'ghost install redownload':'ghost install',true);
  d.disabled=!p.download_url||downloading.has(p.post_url)||pendingDeletes.has(p.post_url);
  d.setAttribute('aria-label',d.title+' '+p.title);actions.append(d);
  if(local.length){
    const remove=iconButton('delete','Delete installed copy',()=>void deletePost(p),'ghost install btn-delete',true);
    remove.disabled=downloading.has(p.post_url)||pendingDeletes.has(p.post_url);
    actions.append(remove);
  }
  body.append(actions);
  c.append(thumb,star,body,makeTransfer(p.post_url,'card-transfer'));return c;
}
function drawFeed(animate=false){
  const filtered=pbr?posts.filter(p=>p.pbr_ready):posts;
  text('feed-ledger',posts.length?filtered.length+' shown · '+(vehicle?.name??'All vehicles'):'WT Live camouflages');
  text('feed-state',filtered.length?'':pbr&&posts.length?'No PBR skins in this page. Load more or clear the filter.':'No skins match the current filters.');
  q('grid').replaceChildren(...filtered.map((post,i)=>{
    const node=card(post);
    if(animate&&i<12){node.classList.add('arrive');node.style.setProperty('--order',String(i));}
    return node;
  }));
}
function renderFavorites(){
  const target=q('favorite-list');target.replaceChildren();
  if(!favorites.size){target.append(el('p','muted','Star a skin to save it here.'));return;}
  for(const url of favorites){
    const p=favoritePosts[url];if(p){target.append(card(p));continue;}
    const r=el('div','panel');r.append(el('p','muted','Saved WT Live post'),btn('Open post',()=>void openPost(url)),btn('Remove',()=>{
      favorites.delete(url);void api('favorites',{urls:[...favorites]}).catch(e=>error('Could not save favorites',e));renderFavorites();
    }));target.append(r);
  }
}
async function openPost(url:string){
  const match=url.match(/^https:\/\/live\.warthunder\.com\/post\/(\d+)\/([A-Za-z-]+)\/$/);
  if(!match){error('Could not open post','Invalid WT Live address');return;}
  try{await invoke('show_post',{id:match[1],lang:match[2]});}catch(e){error('Could not open post',e);}
}
function details(p:Post){
  const container=q('detail-content');container.replaceChildren();
  const top=el('div','dialog-head'), title=el('div');
  title.append(el('span','eyebrow','WT LIVE POST'),el('h2','',p.title));
  const dialog=q<HTMLDialogElement>('details');top.append(title,iconButton('close','Close',()=>dialog.close(),'ghost close',true));container.append(top);
  const gallery=el('div'), images=p.images??[];let at=0;
  function paint(){gallery.replaceChildren();if(images[at])gallery.append(image(images[at],'preview'));
    if(images.length>1){const line=el('div','actions');line.append(iconButton('arrowLeft','Previous image',()=>{at=(at+images.length-1)%images.length;paint();},'ghost',true),el('span','meta',(at+1)+' / '+images.length),iconButton('arrowRight','Next image',()=>{at=(at+1)%images.length;paint();},'ghost',true));gallery.append(line);}}
  paint();container.append(gallery);
  container.append(el('p','meta',[p.creator,p.publication_date,p.file_size?fmt(p.file_size):'',p.pbr_ready?'PBR ready':''].filter(Boolean).join(' · ')));
  if(p.description)container.append(el('p','description',p.description));
  const actions=el('div','actions');
  const local=localMatches(p).length>0;
  const d=iconButton(local?'refresh':'download',local?'Re-download skin':'Download & install',()=>void installOnline(p),local?'ghost redownload':'primary');
  d.disabled=!p.download_url||downloading.has(p.post_url)||pendingDeletes.has(p.post_url);
  actions.append(d,iconButton('external','Open on WT Live',()=>void openPost(p.post_url)),btn(favorites.has(p.post_url)?'Remove favorite':'Save favorite',()=>{toggledFavorite(p);details(p);}));
  if(local){
    const remove=iconButton('delete','Delete installed copy',()=>void deletePost(p),'ghost btn-delete');
    remove.disabled=downloading.has(p.post_url)||pendingDeletes.has(p.post_url);
    actions.append(remove);
  }
  dialog.dataset.post=p.post_url;
  container.append(actions,makeTransfer(p.post_url,'detail-transfer'));if(!dialog.open)dialog.showModal();
}
async function refreshInstalled(){
  if(!desktop)return;
  try{
    const result=await api<{items:Installed[];manifest:Record<string,string[]>}>('installed');
    installed=result.items;installedMap=result.manifest;
    text('badge',String(installed.length));
    const list=q('installed-list');list.replaceChildren();
    if(!installed.length)list.append(el('p','message',game.game?'No installed skins found. Drop a ZIP or choose a skin from WT Live.':'Set your War Thunder folder in Settings.'));
    for(const s of installed){
      const line=el('div','entry'),label=el('div','entry-label'),copy=el('div');
      copy.append(el('strong','',s.title),el('div','meta',s.kind+' · '+fmt(s.size)));label.append(glyph(s.kind==='folder'?'folder':'file'),copy);
      const remove=iconButton('delete','Delete',()=>void deleteSkin(s),'ghost btn-delete');line.append(label,remove);list.append(line);
    }
    if(view==='browse'&&posts.length)drawFeed();
    if(view==='favorites')renderFavorites();
  }catch(e){error('Could not list installed skins',e);}
}
async function deletePost(p:Post){
  if(downloading.has(p.post_url)||pendingDeletes.has(p.post_url))return;
  const targets=[...new Set(localMatches(p))];
  if(!targets.length)return;
  pendingDeletes.add(p.post_url);
  try {
    const label=targets.length===1?'the installed copy of this skin':targets.length+' installed copies';
    if(!await confirm('Remove '+label+' from War Thunder?\n\n'+targets.join('\n')+'\n\nRecovery copies will be kept next to UserSkins.',{title:'Delete installed skin',kind:'warning',okLabel:'Delete',cancelLabel:'Cancel'}))return;
    if(downloading.has(p.post_url))return;
    for(const folder of targets)await api<string>('archive',{id:folder});
    log('Deleted '+p.title+' from UserSkins');
    toast('Skin deleted','A recovery copy was kept next to UserSkins.');
  }catch(e){error('Could not delete every installed copy',e);}
  finally{
    pendingDeletes.delete(p.post_url);
    await refreshInstalled();
    const dialog=q<HTMLDialogElement>('details');
    if(dialog.open&&dialog.dataset.post===p.post_url)details(p);
  }
}
async function deleteSkin(s:Installed){
  try {
    if(!await confirm('Remove “'+s.title+'” from War Thunder? A recovery copy will be kept next to UserSkins.',{title:'Delete installed skin',kind:'warning',okLabel:'Delete',cancelLabel:'Cancel'}))return;
    const path=await api<string>('archive',{id:s.id});log('Deleted '+s.title+' from UserSkins');
    toast('Skin deleted','Recovery copy: '+path);await refreshInstalled();
  }catch(e){error('Could not delete skin',e);}
}
async function chooseGame(auto=false){
  try{
    const path=auto?'':await open({directory:true,multiple:false,title:'Choose the War Thunder installation'});
    if(path===null)return;
    applySettings(await api<Settings>('set_game',{path}));
    await refreshInstalled();log('War Thunder installation found');
  }catch(e){error('Could not set game folder',e);}
}
async function showFolder(){
  try{await invoke('show_userskins',{id:id()});}catch(e){error('Could not open UserSkins',e);}
}
async function importPaths(paths:string[]){
  if(!paths.length)return;
  const t=toast('Importing skin','Checking archive or folder…',false,0); t.append(el('progress'));
  try{
    const names=await api<string[]>('import',{paths});t.remove();toast('Skin installed',names.join(', '));
    log('Imported '+names.length+' skin'+(names.length===1?'':'s'));await refreshInstalled();
  }catch(e){t.remove();error('Import failed',e);}
}
async function chooseImport(folder:boolean){
  try{
    const pick=await open(folder?{directory:true,multiple:false,title:'Choose the unpacked skin folder'}:{multiple:true,title:'Choose skin files',filters:[{name:'Skin archives and files',extensions:['zip','blk','dds','tga','png']}]});
    if(pick)await importPaths(Array.isArray(pick)?pick:[pick]);
  }catch(e){error('Could not choose skin',e);}
}
async function installOnline(p:Post){
  if(downloading.has(p.post_url)||pendingDeletes.has(p.post_url)||!p.download_url)return;
  if(!game.game){error('Game folder required','Choose the War Thunder installation first.'); showPage('settings');return;}
  if(game.userskinsError){error('UserSkins unavailable',game.userskinsError);showPage('settings');return;}
  const requestId=id(); downloading.set(p.post_url,requestId);
  updateTransfer(p.post_url,{stage:'Connecting to WT Live',received:0,total:0});
  void playSound('start');
  const t=toast(p.title,'',false,0);
  t.classList.add('transfer-toast');t.setAttribute('aria-live','off');t.querySelector('small')?.remove();
  const cancel=btn('Cancel',()=>{void api('cancel',{id:requestId}).catch(e=>error('Could not cancel download',e));});
  t.append(makeTransfer(p.post_url),cancel);
  const onEvent=new Channel<Progress>();
  onEvent.onmessage=e=>{
    updateTransfer(p.post_url,e);
    if(e.stage==='Installing')cancel.disabled=true;
  };
  if(view==='browse')drawFeed();else if(view==='favorites')renderFavorites();
  try{
    const paths=await api<string[]>('download',{url:p.download_url,post:p.post_url,title:p.title},requestId,onEvent);
    t.remove();void playSound('done');toast('Installed',paths.join(', '));log('Installed '+p.title);await refreshInstalled();
  }catch(e){t.remove();if(/cancelled/i.test(escapeError(e)))toast('Download cancelled','No skin was installed.');else{void playSound('error');error('Download or install failed',e);}}
  finally{
    downloading.delete(p.post_url);updateTransfer(p.post_url);
    if(view==='browse'&&posts.length)drawFeed();
    if(view==='favorites')renderFavorites();
    const dialog=q<HTMLDialogElement>('details');
    if(dialog.open&&dialog.dataset.post===p.post_url)details(p);
  }
}
async function refresh(){
  const b=q<HTMLButtonElement>('refresh');
  if(b.disabled)return;
  b.disabled=true;b.classList.add('working');
  try{if(vehicleMode==='auto')await poll(true);else await refreshFeed();void refreshInstalled();}
  finally{b.disabled=false;b.classList.remove('working');}
}
qs('[data-nav]').forEach(x=>x.onclick=()=>showPage(x.dataset.nav as Page));
qs('[data-folder]').forEach(x=>x.onclick=()=>void showFolder());
qs('[data-close]').forEach(x=>x.onclick=()=>q<HTMLDialogElement>(x.dataset.close!).close());
q('refresh').onclick=()=>void refresh();
const soundToggle=q<HTMLInputElement>('sound-enabled');
const soundPreview=q<HTMLButtonElement>('preview-sound');
soundToggle.checked=soundEnabled();soundPreview.disabled=!soundToggle.checked;
soundToggle.onchange=()=>{setSoundEnabled(soundToggle.checked);soundPreview.disabled=!soundToggle.checked;};
soundPreview.onclick=()=>void playSound('done');
q('pick-vehicle').onclick=()=>void pickVehicle();
q('auto').onclick=()=>{activateVehicle(undefined,'auto');void poll(true);};
q('all').onclick=()=>activateVehicle(undefined,'all');
q('more').onclick=()=>void getFeed(true);
q('pbr').onclick=()=>{pbr=!pbr;q('pbr').setAttribute('aria-pressed',String(pbr));if(posts.length)drawFeed();};
q('installed-refresh').onclick=()=>void refreshInstalled();
q('folder-pick').onclick=()=>void chooseGame();
q('folder-detect').onclick=()=>void chooseGame(true);
setupVehiclePicker();
q('pin-vehicle').onclick=()=>{if(vehicle)toggleVehiclePin(vehicle);};
drawVehicle();
q('import-files').onclick=()=>void chooseImport(false);
q('import-dir').onclick=()=>void chooseImport(true);
q('diagnose').onclick=async()=>{text('diagnostic-output','Running checks…');try{text('diagnostic-output',JSON.stringify(await api('diagnostics'),null,2));}catch(e){text('diagnostic-output',escapeError(e));}};
q('refresh-catalog').onclick=async()=>{try{const list=await loadCatalog(true);log('Updated vehicle catalog · '+list.length+' vehicles');toast('Catalog refreshed',list.length+' vehicles available');}catch(e){error('Could not refresh catalog',e);}};
function layout(rows:boolean){
  q('grid').classList.toggle('rows',rows);
  q('grid-mode').classList.toggle('active',!rows);q('list-mode').classList.toggle('active',rows);persistence('rows',rows);
}
layout(readLocal('rows',false));
q('grid-mode').onclick=()=>layout(false);q('list-mode').onclick=()=>layout(true);
let debounce=0;
query.oninput=()=>{window.clearTimeout(debounce);debounce=window.setTimeout(()=>void refreshFeed(),300);};
sort.onchange=()=>{persistence('sort',sort.value);void refreshFeed();};
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();showPage('browse');query.focus();}});
document.querySelector('main')?.addEventListener('scroll',e=>{const sc=e.currentTarget as HTMLElement;if(view==='browse'&&hasMore&&!feedLoading&&sc.scrollHeight-sc.scrollTop-sc.clientHeight<140)void getFeed(true);});
if(desktop){
  void getCurrentWebview().onDragDropEvent(e=>{
    const p=e.payload;
    q('drop').classList.toggle('drag',p.type==='enter'||p.type==='over');
    if(p.type==='drop')void importPaths(p.paths);
  }).catch(e=>error('Drag and drop unavailable',e));
  void api<Settings>('settings').then(applySettings).then(refreshInstalled).catch(e=>error('Could not start backend',e));
  void poll();window.setInterval(()=>void poll(),4200);
}else{
  text('rail-status','Design preview');
  log('Design preview · backend available in the Windows app');
}
void refreshFeed();
