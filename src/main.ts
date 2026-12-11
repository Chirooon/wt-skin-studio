import './style.css';
import { changeLanguage, language, localizeMarkup, tr, type AppLanguage } from './i18n';

localizeMarkup();
import { Channel, invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { playSound, soundEnabled, setSoundEnabled, type Sound } from './sound';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';

import vehicleRatings from './vehicle-ratings.json';
import {type Vehicle, type VehicleSort, formatBattleRating, vehicleRating, artUrl, classUrl, filterVehicles, flagUrl, nationName, nations, recordVehicle, vehicleCategories, vehicleHistory} from './vehicle-picker';
type Post={post_id:string; lang_group:number; title:string; creator:string; thumbnail_url:string; images:string[]; download_count:number; likes:number; publication_date:string; post_url:string; download_url:string; file_name:string; file_size:number; description:string; pbr_ready:boolean; vehicle_slug?:string};
type InstallTarget='live'|'dev';
type Settings={game:string; skins:string; target:InstallTarget; favorites?:string[]; userskinsError?:string; available?:Record<InstallTarget,boolean>; mirrorEnabled?:boolean};
type CopyReport={copied:number;skipped:number;failed:number;errors:string[];skipped_loose?:number};
type InstallResult={names:string[];mirror?:CopyReport & {target:InstallTarget}};
type Installed={id:string; title:string; kind:string; size:number; vehicles:Vehicle[]; post?:string; thumbnail?:string};
type Progress={stage:string; received:number; total:number; target:InstallTarget};
type Hangar={online:boolean;slug?:string|null;source?:'indicators'|'web'|null};
type Page='browse'|'installed'|'favorites'|'settings'|'about';
const q=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const qs=(selector:string)=>document.querySelectorAll<HTMLButtonElement>(selector);
const text=(id:string,v:string)=>{q(id).textContent=tr(v);};
const el=<K extends keyof HTMLElementTagNameMap>(tag:K, cls='', content='')=>{
  const n=document.createElement(tag); n.className=cls; n.textContent=tr(content); return n;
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
  b.title=tr(label);b.setAttribute('aria-label',tr(label));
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
let game:Settings={game:'',skins:'',target:'live'}, hangar:Hangar={online:false}, polling=false;
let switchingGame=false;
const installTargetPicker=q<HTMLSelectElement>('install-target');
const installedTargetPicker=q<HTMLSelectElement>('installed-target-picker');
const targetName=(target:InstallTarget)=>target==='dev'?'Dev Server':'Live game';
const mirrorSwitch=q<HTMLInputElement>('mirror-install');
let installed:Installed[]=[], installedMap:Record<string,string[]>={};
const installedSelection=new Set<string>();
const installedPreviews=new Map<string,Promise<string>>();
let installedLoading=0;
let changingInstalled=false;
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

function showFooterStatus(message=game.userskinsError||game.skins||'Choose your War Thunder installation in Settings'){
  const footer=q('footer-state');
  footer.textContent=tr(message);
  footer.title=tr(message);
}
function log(s:string){
  installationLog.unshift(new Date().toLocaleTimeString()+'  '+s);
  text('event-log',installationLog.slice(0,40).join('\n'));
  showFooterStatus(s);
  window.clearTimeout(logTimer);
  logTimer=window.setTimeout(()=>showFooterStatus(),9700);
}
function toast(title:string,message:string,bad=false,ttl=4700):HTMLElement{
  const t=el('div','toast'+(bad?' bad':''));
  t.append(el('b','',title),el('small','',message)); q('toasts').append(t);
  if(ttl)window.setTimeout(()=>t.remove(),ttl);
  return t;
}
function error(title:string,e:unknown){const message=escapeError(e);log(title+': '+message);toast(title,message,true,8000);}
const desktop=Boolean((window as Window & {__TAURI_INTERNALS__?:unknown}).__TAURI_INTERNALS__);

function setupWindowControls(){
  const controls=document.querySelector<HTMLElement>('.window-controls')!;
  const appWindow=getCurrentWindow();
  const maximize=q<HTMLButtonElement>('window-maximize');

  async function syncMaximize(){
    const maximized=await appWindow.isMaximized();
    const label=tr(maximized?'Restore window':'Maximize');
    if(maximize.title===label)return;
    maximize.title=label;
    maximize.setAttribute('aria-label',label);
    maximize.replaceChildren(glyph(maximized?'restore':'maximize'));
  }

  const handleError=(cause:unknown)=>error('Window control failed',cause);
  q('window-minimize').onclick=()=>void appWindow.minimize().catch(handleError);
  maximize.onclick=()=>void appWindow.toggleMaximize().then(syncMaximize).catch(handleError);
  q('window-close').onclick=()=>void appWindow.close().catch(handleError);
  void appWindow.onResized(()=>void syncMaximize().catch(handleError)).catch(handleError);
  void syncMaximize().catch(handleError);
  controls.hidden=false;
}

function showPage(p:Page){
  view=p;
  for(const name of ['browse','installed','favorites','settings','about'])q(name).hidden=name!==p;
  qs('[data-nav]').forEach(x=>{x.classList.toggle('selected',x.dataset.nav===p); if(x.dataset.nav===p)x.setAttribute('aria-current','page');else x.removeAttribute('aria-current');});
  document.querySelector('main')?.scrollTo(0,0);
  if(p==='installed'){renderInstalled();void refreshInstalled();}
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
  const stage=state.stage==='Downloading'?(state.target==='dev'?'Downloading to Dev Server':'Downloading to Live game')
    :state.stage==='Installing'?(state.target==='dev'?'Installing to Dev Server':'Installing to Live game')
    :tr(state.stage)+' · '+tr(targetName(state.target));
  root.querySelector('.transfer-stage')!.textContent=tr(stage);
  root.querySelector('.transfer-meta')!.textContent=percent===null?bytes:percent+'%';
  const bar=root.querySelector('progress')!;
  bar.setAttribute('aria-label',tr(stage));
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
  const changed=game.target!==s.target||game.game!==s.game;
  game=s;
  installTargetPicker.value=s.target;
  installedTargetPicker.value=s.target;
  syncCopyControls();
  text('installed-target',targetName(s.target));
  if(changed){
    ++installedLoading;
    installed=[];
    installedMap={};
    installedSelection.clear();
    text('installed-copy-result','');
    installedPreviews.clear();
    text('badge','0');
    renderInstalled();
    if(view==='browse'&&posts.length)drawFeed();
    if(view==='favorites')renderFavorites();
  }
  text('game-path',game.game||'No game folder selected.');
  text('skins-path',game.userskinsError||game.skins||'Choose your War Thunder folder first.');
  if(s.favorites)favorites=new Set(s.favorites);
  showFooterStatus();
  if(game.userskinsError){
    log(game.userskinsError);
    toast('UserSkins unavailable',game.userskinsError,true,8000);
  }
}

function drawConnection(){
  q('rail-dot').classList.toggle('online',hangar.online);
  text('rail-status',hangar.online?'Game connected':'Game offline');
}
function drawVehicle(){
  const title=q('vehicle-title');
  title.textContent=vehicle?displayVehicleName(vehicle.name):vehicleMode==='all'?tr('All vehicles'):'';
  title.hidden=!title.textContent;
  text('vehicle-caption',vehicle?[nationName(vehicle.country),categoryLabel(vehicle.vehicle_type),vehicle.vehicle_class.replaceAll('_',' ')].filter(Boolean).join(' · ')||'Community skins for the selected vehicle':vehicleMode==='all'?'Browse WT Live without a vehicle filter.':hangar.slug?'Choose your vehicle from the catalog.':hangar.online?'Select a vehicle in War Thunder or choose one here.':'Choose a vehicle to see its skins.');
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
function vehicleClassIcon(type:string,role=''){
  return type==='aircraft'?document.createDocumentFragment():wikiImage(classUrl(type,role),'wt-class');
}
function pickerClassIcon(type:string,role=''){
  return wikiImage(classUrl(type,role),'wt-class');
}
function displayVehicleName(name:string){
  return name.replaceAll('','✡');
}
async function loadVehicleSymbols(){
  try{
    const encoded=await api<string>('vehicle_symbols');
    if(!encoded)return;
    const bytes=Uint8Array.from(atob(encoded),character=>character.charCodeAt(0));
    const font=await new FontFace('WT Vehicle Symbols',bytes).load();
    document.fonts.add(font);
  }catch{/* standard display symbols remain available offline */}
}
function rememberVehicle(v:Vehicle){
  if(recentVehicles[0]?.slug===v.slug)return;
  recentVehicles=recordVehicle(recentVehicles,v);
  persistence('recentVehicles',recentVehicles);
}
function labelVehiclePin(button:HTMLButtonElement,v:Vehicle){
  const on=pinnedVehicles.some(x=>x.slug===v.slug),label=(on?'Unpin ':'Pin ')+displayVehicleName(v.name);
  button.setAttribute('aria-pressed',String(on));button.setAttribute('aria-label',label);button.title=tr(label);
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
    button.title=displayVehicleName(v.name)+' / '+nationName(v.country);
    button.append(vehicleFlag(v.country),vehicleClassIcon(v.vehicle_type,v.vehicle_class),el('span','wt-name',displayVehicleName(v.name)));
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
  pickerCategory='';pickerLimit=24;pickerLoading=!vehicles.length;pickerFailure='';
  setPickerNation('');
  q<HTMLSelectElement>('vehicle-sort').value='match';
  q<HTMLSelectElement>('vehicle-br').value='';
  q<HTMLInputElement>('vehicle-with-skins').checked=false;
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
  const rating=vehicleRating(vehicleRatings,v.slug);
  const ratingLabel=rating===undefined?'':formatBattleRating(rating)+' RB';
  select.setAttribute('aria-label',[displayVehicleName(v.name),nationName(v.country),categoryLabel(v.vehicle_type),ratingLabel].filter(Boolean).join(' / '));
  if(withPreview){
    const art=el('span','vehicle-preview');
    art.append(pickerClassIcon(v.vehicle_type,v.vehicle_class));
    const url=artUrl(v.slug);
    if(url){
      const thumb=el('img','vehicle-thumb');thumb.alt='';thumb.decoding='async';thumb.loading='lazy';thumb.referrerPolicy='no-referrer';
      thumb.onload=()=>art.classList.add('loaded');thumb.onerror=()=>thumb.remove();thumb.src=url;art.append(thumb);
    }
    select.append(art);
  }
  const desc=el('span','vehicle-ident');
  desc.append(el('strong','vehicle-name wt-name',displayVehicleName(v.name)));
  const meta=el('span','vehicle-meta');meta.append(vehicleFlag(v.country),el('span','',nationName(v.country)||'Unknown nation'),pickerClassIcon(v.vehicle_type,v.vehicle_class),el('span','',categoryLabel(v.vehicle_type)));
  desc.append(meta);
  const stats=el('span','vehicle-stats');
  if(ratingLabel)stats.append(el('span','vehicle-rating',ratingLabel));
  stats.append(el('span','vehicle-count',v.skin_count.toLocaleString()+(v.skin_count===1?' skin':' skins')));
  select.append(desc,stats);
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
  const sort=q<HTMLSelectElement>('vehicle-sort').value as VehicleSort;
  const rating=q<HTMLSelectElement>('vehicle-br').value;
  const withSkins=q<HTMLInputElement>('vehicle-with-skins').checked;
  const showMatches=Boolean(query||pickerCategory||pickerNation||rating||withSkins||sort!=='match');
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
  if(!showMatches){
    const seen=new Set(pinnedVehicles.map(v=>v.slug));
    group('Pinned',pinnedVehicles);
    group('Recent',recentVehicles.filter(v=>!seen.has(v.slug)));
  }
  if(pickerLoading){
    text('catalog-state','Loading vehicle catalog…');
  }else if(pickerFailure){
    text('catalog-state','WT Live catalog unavailable. Saved vehicles are still shown.');
    content.append(btn('Retry catalog',()=>{q<HTMLDialogElement>('vehicle-dialog').close();void pickVehicle();}));
  }else{
    const items=filterVehicles(vehicles,query,pickerCategory,pickerNation,{
      sort, ratings:vehicleRatings, rating:rating===''?undefined:Number(rating), withSkins
    });
    const count=Math.min(items.length,pickerLimit);
    text('catalog-state',showMatches?(items.length?items.length.toLocaleString()+(items.length===1?' vehicle':' vehicles'):'No vehicles found.'):'Search by name or use the filters to find a vehicle.');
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
function setPickerNation(key:string){
  pickerNation=key;
  const label=q('vehicle-nation-label');
  label.replaceChildren();
  if(key)label.append(vehicleFlag(key));
  label.append(tr(key?nationName(key):'All nations'));
  for(const option of q('vehicle-nations').querySelectorAll<HTMLButtonElement>('button')){
    option.setAttribute('aria-pressed',String(option.dataset.nation===key));
  }
  q<HTMLDetailsElement>('vehicle-nation').open=false;
}
function setupVehiclePicker(){
  const tabs=q('vehicle-categories');
  const nationPicker=q<HTMLDetailsElement>('vehicle-nation');
  const nationSummary=nationPicker.querySelector('summary')!;
  const nationOptions=q('vehicle-nations');
  for(const [key,label] of vehicleCategories){
    const button=btn(label,()=>{pickerCategory=key;pickerLimit=24;drawPicker();},'ghost category-button');
    button.dataset.category=key;button.setAttribute('aria-pressed',String(!key));
    if(key)button.prepend(pickerClassIcon(key));tabs.append(button);
  }
  const nationEntries=Object.entries(nations).sort((a,b)=>a[1].localeCompare(b[1]));
  for(const [key,label] of [['','All nations'],...nationEntries]){
    const option=btn(label,()=>{setPickerNation(key);nationSummary.focus();pickerLimit=24;drawPicker();},'nation-option');
    if(key)option.prepend(vehicleFlag(key));
    option.dataset.nation=key;
    option.setAttribute('aria-pressed',String(!key));
    nationOptions.append(option);
  }
  nationPicker.addEventListener('focusout',event=>{
    if(event.relatedTarget instanceof Node&&!nationPicker.contains(event.relatedTarget))nationPicker.open=false;
  });
  nationPicker.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&nationPicker.open){
      event.preventDefault();
      nationPicker.open=false;
      nationSummary.focus();
    }
  });
  const ratingSelect=q<HTMLSelectElement>('vehicle-br');
  for(const rating of [...new Set(Object.values(vehicleRatings))].sort((a,b)=>a-b)){
    const option=el('option','',formatBattleRating(rating)+' RB');
    option.value=String(rating);
    ratingSelect.append(option);
  }
  for(const id of ['vehicle-sort','vehicle-br','vehicle-with-skins']){
    q(id).onchange=()=>{pickerLimit=24;drawPicker();};
  }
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
  q('grid').removeAttribute('aria-busy');
  text('feed-loading','');
  q('more').hidden=true;
  if(!desktop){text('feed-state','Layout preview only. Launch the desktop app to connect to the backend.');q('grid').replaceChildren();return;}
  if(vehicleMode!=='all'&&!vehicle){
    text('feed-state',hangar.slug?'Choose the vehicle from the catalog or refresh the hangar.':hangar.online?'War Thunder hasn’t reported a vehicle. Choose one from the Hangar panel.':'Choose a vehicle or select All vehicles to browse WT Live.');
    q('grid').replaceChildren();return;
  }
  return getFeed(false);
}
async function getFeed(append:boolean){
  if(feedLoading)return;
  const current=generation;
  const page=append?selectedPage+1:0;
  const grid=q('grid');
  const more=q<HTMLButtonElement>('more');
  feedLoading=true;
  more.disabled=true;
  grid.setAttribute('aria-busy','true');
  text('feed-loading',append?'Loading more skins':'Loading skins');
  if(append){
    more.textContent=tr('Loading…');
  }else{
    text('feed-state','');
    grid.replaceChildren(...Array.from({length:8},()=>{
      const skeleton=el('div','placeholder');
      skeleton.setAttribute('aria-hidden','true');
      skeleton.append(el('div','placeholder-art'),el('div','placeholder-title'),el('div','placeholder-byline'));
      return skeleton;
    }));
  }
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
    if(current===generation){
      feedLoading=false;
      grid.removeAttribute('aria-busy');
      text('feed-loading','');
      more.disabled=false;
      more.textContent=tr('Load more');
      more.hidden=!hasMore;
    }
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
  const thumb=btn('',()=>details(p,thumb),'thumb');
  thumb.setAttribute('aria-label','View '+p.title);
  thumb.append(glyph('image'),el('span','','No preview'));
  if(p.thumbnail_url){const i=image(p.thumbnail_url);i.loading='lazy';thumb.append(i);}
  const favorite=favorites.has(p.post_url);
  const star=iconButton('star',favorite?'Remove favorite':'Add favorite',()=>toggledFavorite(p),'star'+(favorite?' active':''),true);
  star.setAttribute('aria-label',tr(favorite?'Remove favorite':'Add favorite'));star.setAttribute('aria-pressed',String(favorite));
  const body=el('div','card-body');
  const title=btn(p.title,()=>details(p),'card-title');title.title=p.title;
  const byline=[p.creator,p.pbr_ready?'PBR':''].filter(Boolean).join(' · ');
  const caption=el('div','card-caption');
  caption.append(el('div','meta',byline));
  body.append(title,caption);
  const local=localMatches(p);
  const actions=el('div','card-actions');
  actions.append(star);
  const d=iconButton(local.length?'refresh':'download',local.length?'Re-download and install':'Download and install',()=>void installOnline(p),local.length?'ghost install redownload':'ghost install',true);
  d.disabled=!p.download_url||downloading.has(p.post_url)||pendingDeletes.has(p.post_url);
  d.setAttribute('aria-label',d.title+' '+p.title);actions.append(d);
  if(local.length){
    const remove=iconButton('delete','Delete installed copy',()=>void deletePost(p),'ghost install btn-delete',true);
    remove.disabled=downloading.has(p.post_url)||pendingDeletes.has(p.post_url);
    actions.append(remove);
  }
  caption.append(actions);
  c.append(thumb,body,makeTransfer(p.post_url,'card-transfer'));return c;
}
function drawFeed(animate=false){
  const filtered=pbr?posts.filter(p=>p.pbr_ready):posts;
  text('feed-ledger',posts.length?filtered.length+' shown · '+(vehicle?displayVehicleName(vehicle.name):'All vehicles'):'WT Live camouflages');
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
function useBackdropDismiss(dialog:HTMLDialogElement){
  function outside(event:MouseEvent){
    const bounds=dialog.getBoundingClientRect();
    return event.target===dialog&&(event.clientX<bounds.left||event.clientX>=bounds.right||
      event.clientY<bounds.top||event.clientY>=bounds.bottom);
  }
  let beganOutside=false;
  dialog.addEventListener('pointerdown',event=>{beganOutside=outside(event);});
  dialog.addEventListener('click',event=>{
    if(beganOutside&&outside(event))dialog.close();
    beganOutside=false;
  });
  dialog.addEventListener('close',()=>{beganOutside=false;});
}

function showPreview(dialog:HTMLDialogElement,origin?:HTMLElement){
  const source=origin?.getBoundingClientRect();
  dialog.showModal();
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const target=dialog.getBoundingClientRect();
  const x=source?Math.max(0,Math.min(target.width,source.left+source.width/2-target.left)):target.width/2;
  const y=source?Math.max(0,Math.min(target.height,source.top+source.height/2-target.top)):target.height/2;
  dialog.animate([
    {transformOrigin:x+'px '+y+'px',transform:'scale(.94)',opacity:.35},
    {transformOrigin:x+'px '+y+'px',transform:'scale(1)',opacity:1},
  ],{duration:225,easing:'cubic-bezier(.2,.7,.25,1)'});
}

function enlargeImage(preview:HTMLImageElement){
  if(!preview.naturalWidth)return;
  const viewer=q<HTMLDialogElement>('image-viewer');
  const art=q<HTMLImageElement>('image-viewer-art');
  art.width=preview.naturalWidth;
  art.height=preview.naturalHeight;
  art.alt=preview.alt;
  art.src=preview.currentSrc||preview.src;
  showPreview(viewer,preview);
}

function details(p:Post,origin?:HTMLElement){
  const container=q('detail-content');
  const dialog=q<HTMLDialogElement>('details');
  const samePost=dialog.open&&dialog.dataset.post===p.post_url;
  const previousScroll=samePost?container.querySelector('.detail-scroll')?.scrollTop??0:0;
  const previousImage=samePost?Number(dialog.dataset.image??0):0;
  container.replaceChildren();

  const top=el('header','dialog-head detail-heading'), title=el('div');
  const heading=el('h2','',p.title);
  heading.id='detail-title';
  const byline=[p.creator,p.file_size?fmt(p.file_size):'',p.pbr_ready?'PBR':''].filter(Boolean).join(' · ');
  title.append(heading);
  if(byline)title.append(el('p','detail-byline',byline));
  top.append(title,iconButton('close','Close',()=>dialog.close(),'ghost close',true));

  const content=el('div','detail-scroll');
  const images=p.images?.length?p.images:p.thumbnail_url?[p.thumbnail_url]:[];
  let at=Math.min(previousImage,Math.max(0,images.length-1));
  if(images.length){
    const gallery=el('figure','detail-gallery');
    const stage=el('div','detail-stage');
    const count=el('span','gallery-count');
    count.setAttribute('aria-live','polite');
    function paint(){
      const preview=image(images[at],'preview');
      preview.alt=p.title+' — image '+(at+1);
      const zoom=btn('',()=>enlargeImage(preview),'gallery-zoom');
      zoom.setAttribute('aria-label','Enlarge image '+(at+1));
      zoom.disabled=!preview.naturalWidth;
      preview.onload=()=>{zoom.disabled=false;};
      preview.onerror=()=>stage.replaceChildren(el('p','gallery-unavailable','Image unavailable.'));
      zoom.append(preview);
      stage.replaceChildren(zoom);
      count.textContent=(at+1)+' / '+images.length;
      dialog.dataset.image=String(at);
    }
    function step(direction:number){
      at=(at+direction+images.length)%images.length;
      paint();
    }
    gallery.append(stage);
    if(images.length>1){
      const controls=el('figcaption','gallery-controls');
      controls.append(iconButton('arrowLeft','Previous image',()=>step(-1),'ghost',true),count,
        iconButton('arrowRight','Next image',()=>step(1),'ghost',true));
      gallery.append(controls);
    }
    paint();
    content.append(gallery);
  }
  if(p.description)content.append(el('p','description',p.description));
  const actions=el('div','actions detail-actions');
  const local=localMatches(p).length>0;
  const downloadLabel=local?'Re-download skin':'Download & install';
  const d=btn(downloadLabel,()=>void installOnline(p),'primary download-action');
  d.replaceChildren(el('span','download-label',downloadLabel),glyph(local?'refresh':'download'));
  d.setAttribute('aria-label',tr(downloadLabel));
  if(p.file_size>0)d.title=tr(downloadLabel)+' · '+fmt(p.file_size);
  d.disabled=!p.download_url||downloading.has(p.post_url)||pendingDeletes.has(p.post_url);
  const favorite=iconButton('star','Save favorite',()=>{
    toggledFavorite(p);
    labelFavorite();
  },'ghost',true);
  function labelFavorite(){
    const saved=favorites.has(p.post_url);
    favorite.title=tr(saved?'Remove favorite':'Save favorite');
    favorite.setAttribute('aria-label',favorite.title);
    favorite.setAttribute('aria-pressed',String(saved));
  }
  labelFavorite();
  actions.append(d,favorite,iconButton('external','Open on WT Live',()=>void openPost(p.post_url)));
  if(local){
    const remove=iconButton('delete','Delete installed copy',()=>void deletePost(p),'ghost btn-delete');
    remove.disabled=downloading.has(p.post_url)||pendingDeletes.has(p.post_url);
    actions.append(remove);
  }
  dialog.dataset.post=p.post_url;
  const footer=el('div','detail-footer');
  footer.append(actions,makeTransfer(p.post_url,'detail-transfer'));
  container.append(top,content,footer);
  if(!dialog.open)showPreview(dialog,origin);
  content.scrollTop=previousScroll;
}
function removable(item:Installed){
  return !item.post||!downloading.has(item.post);
}

function paintInstalledSelection(){
  const available=installed.filter(removable);
  const selected=available.filter(item=>installedSelection.has(item.id));
  const selectAll=q<HTMLInputElement>('installed-all');
  selectAll.checked=available.length>0&&selected.length===available.length;
  selectAll.indeterminate=selected.length>0&&!selectAll.checked;
  const busy=switchingGame||changingInstalled;
  selectAll.disabled=busy||!available.length;
  q<HTMLButtonElement>('installed-remove').disabled=busy||!selected.length;
  const copy=q<HTMLButtonElement>('installed-copy');
  copy.textContent=tr(game.target==='live'?'Copy selected to Dev':'Copy selected to Live');
  const both=Boolean(game.available?.live&&game.available?.dev);
  copy.disabled=busy||!both||!selected.some(item=>item.kind==='folder');
  copy.title=tr(!both?'Both Live and Dev game folders must be detected.':
    !selected.some(item=>item.kind==='folder')?'Select camouflage folders to copy.':'Existing camouflage folders will not be overwritten.');
  text('installed-selection',selected.length?selected.length+' selected':'');
  const selectableIds=new Set(available.map(item=>item.id));
  for(const checkbox of q('installed-list').querySelectorAll<HTMLInputElement>('.installed-check')){
    checkbox.checked=installedSelection.has(checkbox.value);
    checkbox.disabled=busy||!selectableIds.has(checkbox.value);
    checkbox.closest('.installed-row')?.classList.toggle('is-selected',checkbox.checked);
  }
}

function installedArtwork(item:Installed){
  const media=el('div','installed-art');
  const firstVehicle=item.vehicles[0];
  const fallback=firstVehicle&&firstVehicle.vehicle_type!=='aircraft'?vehicleClassIcon(firstVehicle.vehicle_type,firstVehicle.vehicle_class):glyph('image');
  media.append(fallback);
  function showVehicle(src:string){
    if(!src)return;
    const preview=el('img','installed-render');
    preview.alt='';
    preview.decoding='async';
    preview.onload=()=>{if(!media.dataset.thumbnail)media.replaceChildren(preview);};
    preview.src=src;
  }
  if(firstVehicle)showVehicle(artUrl(firstVehicle.slug));
  const post=item.post;
  const known=post&&(posts.find(p=>p.post_url===post)??favoritePosts[post]);
  const thumbnail=item.thumbnail||(known?known.thumbnail_url:'');
  if(thumbnail)showPost(thumbnail);
  else if(post){
    let preview=installedPreviews.get(post);
    if(!preview){
      preview=api<string>('installed_preview',{post,target:game.target}).catch(()=> '');
      installedPreviews.set(post,preview);
    }
    void preview.then(src=>{if(src)showPost(src);});
  }
  function showPost(src:string){
    const preview=el('img','installed-thumbnail');
    preview.alt='';
    preview.decoding='async';
    preview.onload=()=>{media.dataset.thumbnail='true';media.replaceChildren(preview);};
    preview.src=src;
  }
  return media;
}

function renderInstalled(){
  if(view!=='installed')return;
  const list=q('installed-list');
  const kept=new Set(installed.filter(removable).map(item=>item.id));
  for(const id of installedSelection)if(!kept.has(id))installedSelection.delete(id);
  q('installed-toolbar').hidden=!installed.length;
  text('installed-summary',installed.length===1?'1 skin':installed.length+' skins');
  list.replaceChildren();
  if(!installed.length){
    list.append(el('p','installed-empty',game.game?'No skins installed. Choose one from WT Live or import an unpacked skin folder.':'Choose your War Thunder folder in Settings.'));
  }
  for(const item of installed){
    const row=el('article','installed-row');
    const check=el('input','installed-check');
    check.type='checkbox';
    check.value=item.id;
    check.setAttribute('aria-label','Select '+item.title);
    check.disabled=changingInstalled||!removable(item);
    check.onchange=()=>{
      if(check.checked)installedSelection.add(item.id);else installedSelection.delete(item.id);
      paintInstalledSelection();
    };
    const artwork=installedArtwork(item);
    const copy=el('div','installed-copy');
    copy.append(el('h2','installed-title',item.title));
    if(item.title!==item.id&&item.kind==='folder')copy.append(el('p','installed-folder',item.id));
    const details=el('div','installed-vehicles');
    if(!item.vehicles.length)details.append(el('span','muted','Vehicle unknown'));
    function vehicleLabel(vehicle:Vehicle){
      const label=el('span','installed-vehicle');
      label.append(vehicleFlag(vehicle.country),vehicleClassIcon(vehicle.vehicle_type,vehicle.vehicle_class),
        el('span','wt-name',displayVehicleName(vehicle.name)));
      return label;
    }
    details.append(...item.vehicles.slice(0,2).map(vehicleLabel));
    if(item.vehicles.length>2){
      const more=el('details','installed-more-vehicles');
      const count=item.vehicles.length-2;
      const label=el('summary','',count+' more');
      label.setAttribute('aria-label',count+' more compatible '+(count===1?'vehicle':'vehicles'));
      const variants=el('div','installed-vehicles');
      variants.append(...item.vehicles.slice(2).map(vehicleLabel));
      more.append(label,variants);
      details.append(more);
    }
    copy.append(details,el('p','installed-size',fmt(item.size)+(item.kind==='folder'?'':' · Configuration file')));
    const actions=el('div','installed-actions');
    const post=item.post;
    if(post)actions.append(iconButton('external','Open WT Live post',()=>void openPost(post),'ghost',true));
    const remove=iconButton('delete','Remove '+item.title,()=>void removeInstalled([item.id]),'ghost btn-delete',true);
    remove.disabled=changingInstalled||!removable(item);
    actions.append(remove);
    row.dataset.skinId=item.id;
    row.append(check,artwork,copy,actions);
    list.append(row);
  }
  paintInstalledSelection();
}

async function refreshInstalled(){
  if(!desktop){renderInstalled();return;}
  const generation=++installedLoading;
  try{
    const result=await api<{items:Installed[];manifest:Record<string,string[]>}>('installed',{target:game.target});
    if(generation!==installedLoading)return;
    installed=result.items.map(item=>({...item,vehicles:item.vehicles??[]}));
    installedMap=result.manifest;
    text('badge',String(installed.length));
    renderInstalled();
    if(view==='browse'&&posts.length)drawFeed();
    if(view==='favorites')renderFavorites();
  }catch(e){if(generation===installedLoading)error('Could not list installed skins',e);}
}

async function removeInstalled(ids:string[]){
  if(switchingGame||changingInstalled||!ids.length)return;
  changingInstalled=true;
  const removing=new Set(ids);
  const rows=[...q('installed-list').querySelectorAll<HTMLElement>('.installed-row')]
    .filter(row=>removing.has(row.dataset.skinId??''));
  const affected=new Set(installed.filter(item=>ids.includes(item.id)&&item.post).map(item=>item.post!));
  affected.forEach(post=>pendingDeletes.add(post));
  paintInstalledSelection();
  q('installed-list').querySelectorAll<HTMLInputElement|HTMLButtonElement>('input,button')
    .forEach(control=>{control.disabled=true;});
  rows.forEach(row=>row.classList.add('is-removing'));
  try{
    await api<number>('delete_skins',{ids,target:game.target});
    const detail=q<HTMLDialogElement>('details');
    if(detail.open)detail.close();
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
      await Promise.all(rows.filter(row=>row.isConnected).map(row=>{
        const height=row.getBoundingClientRect().height;
        const motion=row.animate([
          {height:height+'px',opacity:.68,transform:'translateX(0)'},
          {height:height+'px',opacity:0,transform:'translateX(8px)',offset:.42},
          {height:'0px',opacity:0,paddingBlock:0,borderBlockWidth:0,transform:'translateX(8px)'}
        ],{duration:220,easing:'cubic-bezier(.2,.7,.25,1)',fill:'forwards'});
        return motion.finished.catch(()=>{});
      }));
    }
    installed=installed.filter(item=>!removing.has(item.id));
    rows.forEach(row=>row.remove());
    ids.forEach(id=>installedSelection.delete(id));
    text('badge',String(installed.length));
    renderInstalled();
    const label=ids.length===1?'Skin removed':ids.length+' skins removed';
    log(label+' from UserSkins');
    toast(label,'');
  }catch(e){error('Could not remove skins',e);}
  finally{
    changingInstalled=false;
    renderInstalled();
    affected.forEach(post=>pendingDeletes.delete(post));
    await refreshInstalled();
  }
}

async function deletePost(p:Post){
  if(changingInstalled||downloading.has(p.post_url)||pendingDeletes.has(p.post_url))return;
  const ids=[...new Set(localMatches(p))];
  if(!ids.length)return;
  pendingDeletes.add(p.post_url);
  try{await removeInstalled(ids);}
  finally{
    pendingDeletes.delete(p.post_url);
    const dialog=q<HTMLDialogElement>('details');
    if(dialog.open&&dialog.dataset.post===p.post_url)details(p);
  }
}
function syncCopyControls(){
  const both=Boolean(game.available?.live&&game.available?.dev);
  mirrorSwitch.checked=Boolean(game.mirrorEnabled);
  mirrorSwitch.disabled=switchingGame||(!both&&!mirrorSwitch.checked);
  for(const field of ['copy-live-dev','copy-dev-live'])q<HTMLButtonElement>(field).disabled=switchingGame||!both;
  q<HTMLButtonElement>('check-builds').disabled=switchingGame;
  text('dev-status',!game.available?'Checking for a Dev installation.':
    !game.available.dev?'Dev Server not detected. Select Dev Server under Install skins to, then choose its game folder.':
    !game.available.live?'Dev Server detected. Choose the Live game folder to use both builds.':
    'Dev Server and Live game detected.');
}
function lockGameControls(locked:boolean){
  switchingGame=locked;
  for(const field of ['install-target','installed-target-picker','folder-pick','folder-detect']){
    q<HTMLInputElement|HTMLButtonElement>(field).disabled=locked;
  }
  syncCopyControls();
  paintInstalledSelection();
}
function copySummary(report:CopyReport){
  return tr('Copied')+': '+report.copied+' · '+tr('Skipped')+': '+report.skipped+' · '+tr('Failed')+': '+report.failed;
}
function mirrorSummary(report:InstallResult['mirror']){
  return report?' · '+tr(targetName(report.target))+' ('+copySummary(report)+')':'';
}
function reportMirror(report:InstallResult['mirror']){
  if(!report?.errors?.length)return;
  log(report.errors.join('; '));
  toast('Other build: some skins were not copied',report.errors[0],true,7500);
}
async function setMirror(enabled:boolean){
  if(switchingGame){syncCopyControls();return;}
  lockGameControls(true);
  try{applySettings(await api<Settings>('set_mirror',{enabled}));}
  catch(e){error('Could not save mirroring setting',e);}
  finally{lockGameControls(false);}
}
async function checkBuilds(){
  if(switchingGame||changingInstalled)return;
  lockGameControls(true);
  try{applySettings(await api<Settings>('settings'));}
  catch(e){error('Could not check game folders',e);}
  finally{lockGameControls(false);}
}
async function copySelectedInstalled(){
  if(switchingGame||changingInstalled||!game.available?.live||!game.available.dev)return;
  const source=game.target;
  const selected=installed.filter(item=>removable(item)&&installedSelection.has(item.id));
  if(!selected.some(item=>item.kind==='folder'))return;
  const ids=selected.map(item=>item.id);
  lockGameControls(true);
  text('installed-copy-result',source==='live'?'Copying from Live to Dev.':'Copying from Dev to Live.');
  try{
    const report=await api<CopyReport>('copy_selected_skins',{source,ids});
    const note=copySummary(report)+(report.skipped_loose?' · '+tr('Loose configurations skipped')+': '+report.skipped_loose:'');
    text('installed-copy-result',note);
    log(note);
    if(report.errors?.length){
      log(report.errors.join('; '));
      toast('Some skins could not be copied',report.errors[0],true,7500);
    }
  }catch(e){text('installed-copy-result',escapeError(e));error('Could not copy skins',e);}
  finally{lockGameControls(false);}
}
async function copyInstalled(source:InstallTarget){
  if(switchingGame||changingInstalled||!game.available?.live||!game.available.dev)return;
  lockGameControls(true);
  text('skin-copy-result',source==='live'?'Copying from Live to Dev…':'Copying from Dev to Live…');
  try{
    const report=await api<CopyReport>('copy_skins',{source});
    const note=copySummary(report)+(report.skipped_loose?' · '+tr('Loose configurations skipped')+': '+report.skipped_loose:'');
    text('skin-copy-result',note);
    log(note);
    if(report.errors?.length){
      log(report.errors.join('; '));
      toast('Some skins could not be copied',report.errors[0],true,7500);
    }
    await refreshInstalled();
  }catch(e){text('skin-copy-result',escapeError(e));error('Could not copy skins',e);}
  finally{lockGameControls(false);}
}
async function chooseGame(auto=false){
  if(switchingGame||changingInstalled)return;
  lockGameControls(true);
  try{
    const path=auto?'':await open({directory:true,multiple:false,title:tr('Choose the War Thunder installation')+' · '+tr(targetName(game.target))});
    if(path===null)return;
    applySettings(await api<Settings>('set_game',{path,target:game.target}));
    await refreshInstalled();log('War Thunder installation found');
  }catch(e){error('Could not set game folder',e);}
  finally{lockGameControls(false);}
}
async function setInstallTarget(target:InstallTarget){
  if(switchingGame||changingInstalled||target===game.target){installTargetPicker.value=installedTargetPicker.value=game.target;return;}
  lockGameControls(true);
  try{
    applySettings(await api<Settings>('set_target',{target}));
    await refreshInstalled();
  }catch(e){installTargetPicker.value=installedTargetPicker.value=game.target;error('Could not change installation target',e);}
  finally{lockGameControls(false);}
}
async function showFolder(){
  if(switchingGame)return;
  try{await invoke('show_userskins',{id:id(),target:game.target});}catch(e){error('Could not open UserSkins',e);}
}
async function importPaths(paths:string[]){
  if(switchingGame||!paths.length)return;
  const target=game.target;
  const t=toast('Importing skin',tr(targetName(target)),false,0); t.append(el('progress'));
  try{
    const result=await api<InstallResult>('import',{paths,folders_only:true,target,details:true}); const names=result.names;t.remove();toast('Skin installed',tr(targetName(target))+' · '+names.join(', ')+mirrorSummary(result.mirror));reportMirror(result.mirror);
    log('Imported '+names.length+' skin'+(names.length===1?'':'s'));await refreshInstalled();
  }catch(e){t.remove();error('Import failed',e);}
}
async function chooseImport(){
  try{
    const pick=await open({directory:true,multiple:false,title:tr('Choose the unpacked skin folder')});
    if(pick)await importPaths(Array.isArray(pick)?pick:[pick]);
  }catch(e){error('Could not choose folder',e);}
}
async function installOnline(p:Post){
  if(switchingGame||downloading.has(p.post_url)||pendingDeletes.has(p.post_url)||!p.download_url)return;
  if(!game.game){error('Game folder required','Choose the War Thunder installation first.'); showPage('settings');return;}
  if(game.userskinsError){error('UserSkins unavailable',game.userskinsError);showPage('settings');return;}
  const target=game.target;
  const requestId=id(); downloading.set(p.post_url,requestId);
  const detail=q<HTMLDialogElement>('details');
  if(detail.open&&detail.dataset.post===p.post_url){
    const button=detail.querySelector<HTMLButtonElement>('.download-action');
    if(button)button.disabled=true;
  }
  updateTransfer(p.post_url,{stage:'Connecting to WT Live',received:0,total:0,target});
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
    const result=await api<InstallResult>('download',{url:p.download_url,post:p.post_url,title:p.title,fileName:p.file_name,thumbnail:p.thumbnail_url,vehicle:p.vehicle_slug??'',target,details:true},requestId,onEvent); const paths=result.names;
    t.remove();void playSound('done');toast('Installed',tr(targetName(target))+' · '+paths.join(', ')+mirrorSummary(result.mirror));reportMirror(result.mirror);log('Installed '+p.title+' · '+tr(targetName(target)));await refreshInstalled();
  }catch(e){t.remove();if(/cancelled/i.test(escapeError(e)))toast('Download cancelled','No skin was installed.');else{void playSound('error');error('Download or install failed',e);}}
  finally{
    downloading.delete(p.post_url);updateTransfer(p.post_url);
    if(view==='installed')renderInstalled();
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
const languagePicker=q<HTMLSelectElement>('app-language');
languagePicker.value=language;
languagePicker.onchange=()=>changeLanguage(languagePicker.value as AppLanguage);
qs('[data-nav]').forEach(x=>x.onclick=()=>showPage(x.dataset.nav as Page));
qs('[data-folder]').forEach(x=>x.onclick=()=>void showFolder());
qs('[data-close]').forEach(x=>x.onclick=()=>q<HTMLDialogElement>(x.dataset.close!).close());
q('refresh').onclick=()=>void refresh();
const soundToggle=q<HTMLInputElement>('sound-enabled');
const soundPreviews=qs('[data-preview-sound]');
function updateSoundPreviews(){
  soundPreviews.forEach(button=>{button.disabled=!soundToggle.checked;});
}
soundToggle.checked=soundEnabled();
updateSoundPreviews();
soundToggle.onchange=()=>{
  setSoundEnabled(soundToggle.checked);
  updateSoundPreviews();
};
soundPreviews.forEach(button=>{
  button.onclick=()=>void playSound(button.dataset.previewSound as Sound);
});
q('pick-vehicle').onclick=()=>void pickVehicle();
q('auto').onclick=()=>{activateVehicle(undefined,'auto');void poll(true);};
q('all').onclick=()=>activateVehicle(undefined,'all');
q('more').onclick=()=>void getFeed(true);
q('pbr').onclick=()=>{pbr=!pbr;q('pbr').setAttribute('aria-pressed',String(pbr));if(posts.length)drawFeed();};
q('installed-refresh').onclick=()=>void refreshInstalled();
q<HTMLInputElement>('installed-all').onchange=event=>{
  const checked=(event.currentTarget as HTMLInputElement).checked;
  installedSelection.clear();
  if(checked)for(const item of installed.filter(removable))installedSelection.add(item.id);
  paintInstalledSelection();
};
q('installed-remove').onclick=async()=>{
  const ids=installed.filter(item=>removable(item)&&installedSelection.has(item.id)).map(item=>item.id);
  if(ids.length&&ids.length===installed.length){
    const dialog=q<HTMLDialogElement>('remove-all-dialog');
    text('remove-all-message',ids.length===1?'This permanently deletes your only installed skin.':'This permanently deletes all '+ids.length+' installed skins.');
    dialog.returnValue='cancel';
    const result=new Promise<string>(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue),{once:true}));
    dialog.showModal();
    if(await result!=='remove')return;
  }
  await removeInstalled(ids);
};
installTargetPicker.onchange=()=>void setInstallTarget(installTargetPicker.value as InstallTarget);
installedTargetPicker.onchange=()=>void setInstallTarget(installedTargetPicker.value as InstallTarget);
q('installed-copy').onclick=()=>void copySelectedInstalled();
q('folder-pick').onclick=()=>void chooseGame();
q('folder-detect').onclick=()=>void chooseGame(true);
mirrorSwitch.onchange=()=>void setMirror(mirrorSwitch.checked);
q('check-builds').onclick=()=>void checkBuilds();
q('copy-live-dev').onclick=()=>void copyInstalled('live');
q('copy-dev-live').onclick=()=>void copyInstalled('dev');
setupVehiclePicker();
q('pin-vehicle').onclick=()=>{if(vehicle)toggleVehiclePin(vehicle);};
drawVehicle();
q('import-dir').onclick=()=>void chooseImport();
const imageViewer=q<HTMLDialogElement>('image-viewer');
q('image-viewer-close').onclick=()=>imageViewer.close();
useBackdropDismiss(imageViewer);
useBackdropDismiss(q<HTMLDialogElement>('details'));
q('diagnose').onclick=async()=>{text('diagnostic-output','Running checks…');try{text('diagnostic-output',JSON.stringify(await api('diagnostics'),null,2));}catch(e){text('diagnostic-output',escapeError(e));}};
q('refresh-catalog').onclick=async()=>{try{const list=await loadCatalog(true);log('Updated vehicle catalog · '+list.length+' vehicles');toast('Catalog refreshed',list.length+' vehicles available');}catch(e){error('Could not refresh catalog',e);}};
function layout(rows:boolean){
  q('grid').classList.toggle('rows',rows);
  q('grid-mode').classList.toggle('active',!rows);
  q('grid-mode').setAttribute('aria-pressed',String(!rows));
  q('list-mode').classList.toggle('active',rows);
  q('list-mode').setAttribute('aria-pressed',String(rows));
  persistence('rows',rows);
}
layout(readLocal('rows',false));
q('grid-mode').onclick=()=>layout(false);q('list-mode').onclick=()=>layout(true);
let debounce=0;
query.oninput=()=>{window.clearTimeout(debounce);debounce=window.setTimeout(()=>void refreshFeed(),300);};
sort.onchange=()=>{persistence('sort',sort.value);void refreshFeed();};
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();showPage('browse');query.focus();}});
document.querySelector('main')?.addEventListener('scroll',e=>{const sc=e.currentTarget as HTMLElement;if(view==='browse'&&hasMore&&!feedLoading&&sc.scrollHeight-sc.scrollTop-sc.clientHeight<140)void getFeed(true);});
if(desktop){
  setupWindowControls();
  void loadVehicleSymbols();
  void getCurrentWebview().onDragDropEvent(e=>{
    const p=e.payload;
    q('drop').classList.toggle('drag',p.type==='enter'||p.type==='over');
    if(p.type==='drop')void importPaths(p.paths);
  }).catch(e=>error('Drag and drop unavailable',e));
  lockGameControls(true);
  void api<Settings>('settings').then(applySettings).then(refreshInstalled).catch(e=>error('Could not start backend',e)).finally(()=>lockGameControls(false));
  void poll();window.setInterval(()=>void poll(),4200);
}else{
  text('rail-status','Design preview');
  log('Design preview · backend available in the Windows app');
}
void refreshFeed();
