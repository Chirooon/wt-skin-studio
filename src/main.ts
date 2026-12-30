import {makeGallery,loadPreview,previewIndex,type Gallery} from './preview';
import {libraryItems,matchesTerms,retainVisible,searchTerms,selectRange} from './library';
import {createMatchGuard,matchPollInterval} from './match-mode';
import {browseStyle,stylePageHasMatch,styles,type Style} from './skin-style';
import {autoFeedBatch,autoFeedLimit,createFeedRequestGate,shouldAutoPage} from './feed-paging';
import {galleryScrollOffset,reconcileGallery,restoreGalleryOffset} from './browse-gallery';
import {setupImageViewer} from './image-viewer';
import './style.css';
import './ui-feedback.css';
import './match-mode.css';
import './release-notes.css';
import './new-year.css';
import {setupNewYear} from './new-year';
import './onboarding.css';
import './workbench.css';
import './aircraft.css';
import {setupAircraftPreview} from './aircraft-preview';
import {setupReleaseNotes} from './release-notes';
import {installOnboarding} from './onboarding';
import {version as studioVersion} from '../package.json';
import {setupSkinMerge} from './skin-merge';
import {uploadedCockpitPreview,cockpitPreview,forgetCockpitPreviews} from './cockpit-thumbnails';
import {queueCockpitSnapshot} from './cockpit-snapshot-queue';
import {openSkinFolder,openSkinFolderIfEnabled,opensSavedSkinFolders,setOpensSavedSkinFolders} from './skin-folder-preference';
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
type InstallResult={names:string[];stage?:string;mirror?:CopyReport & {target:InstallTarget}};
type Installed={id:string; title:string; kind:string; size:number; changedAt?:number; vehicles:Vehicle[]; cockpitAircraft?:string[]; post?:string; thumbnail?:string};
type Progress={stage:string; received:number; total:number; target:InstallTarget};
type Hangar={online:boolean;inMatch?:boolean|null;slug?:string|null;source?:'indicators'|'state'|'web'|null;status?:'detected'|'no_vehicle_id'|'waiting'|'offline'};
type Page='browse'|'installed'|'merge'|'favorites'|'settings'|'about';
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
let posts:Post[]=[], selectedPage=-1, generation=0, feedLoading=false, hasMore=false, pbr=false;
let game:Settings={game:'',skins:'',target:'live'}, hangar:Hangar={online:false}, polling=false;
let switchingGame=false,exportingCockpit=false;
let matchGuard=createMatchGuard();
let matchModeEnabled=true;
let matchPaused=false, desktopReady=false, desktopExtrasStarted=false;
let deferredInstalled=false, resumeFromIgnore=false, previousVehicleMissing=0;
const installTargetPicker=q<HTMLSelectElement>('install-target');
const installedTargetPicker=q<HTMLSelectElement>('installed-target-picker');
const targetName=(target:InstallTarget)=>target==='dev'?'Dev Server':'Live game';
const mirrorSwitch=q<HTMLInputElement>('mirror-install');
let installed:Installed[]=[], installedMap:Record<string,string[]>={};
const installedSelection=new Set<string>();
const libraryQuery=q<HTMLInputElement>('installed-query');
const libraryKind=q<HTMLSelectElement>('installed-kind');
const librarySort=q<HTMLSelectElement>('installed-sort');
const favoriteQuery=q<HTMLInputElement>('favorite-query');
let visibleInstalled:Installed[]=[];
let selectionAnchor:string|undefined;
function updateCurrentVehicleFilter(){
  const current=libraryKind.querySelector<HTMLOptionElement>('[value=current]')!;
  current.disabled=!vehicle;
  current.textContent=vehicle?displayVehicleName(vehicle.name):tr('Current vehicle');
  if(!vehicle&&libraryKind.value==='current')libraryKind.value='all';
}
function filterLibrary(){
  updateCurrentVehicleFilter();
  return libraryItems(installed,{query:libraryQuery.value,kind:libraryKind.value,sort:librarySort.value,
    current:vehicle?.slug,favorites,countryName:nationName});
}
function libraryChanged(){
  selectionAnchor=undefined;
  renderInstalled();
  if(view==='installed')document.querySelector('main')?.scrollTo(0,0);
}
libraryQuery.oninput=libraryKind.onchange=librarySort.onchange=libraryChanged;
favoriteQuery.oninput=()=>{renderFavorites();document.querySelector('main')?.scrollTo(0,0);};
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
const skinStylePicker=q<HTMLSelectElement>('skin-style');
const savedStyle=readLocal<Style>('skinStyle','all');
let skinStyle:Style=styles.includes(savedStyle)?savedStyle:'all';
skinStylePicker.value=skinStyle;
const styleIcons:Record<Style,string>={all:'filter','no-anime':'sparkles-off','historical-first':'archive-first','historical-only':'archive','anime-only':'sparkles'};
function paintStyleControl(){
  q('skin-style-mark').replaceChildren(glyph(styleIcons[skinStyle]));
  q('skin-style-control').classList.toggle('is-filtered',skinStyle!=='all');
  q('skin-style-note').hidden=skinStyle==='all';
}
paintStyleControl();

const query=q<HTMLInputElement>('query');
sort.value=readLocal('sort','downloads');
if(!sort.value)sort.value='downloads';

function showFooterStatus(message=game.userskinsError||game.skins||'Choose your War Thunder installation in Settings'){
  const footer=q('footer-state');
  footer.textContent=tr(message);
  footer.title=tr(message);
}
function log(s:string,inFooter=true){
  installationLog.unshift(new Date().toLocaleTimeString()+'  '+s);
  text('event-log',installationLog.slice(0,40).join('\n'));
  if(!inFooter)return;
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

const mergeAircraftNames=new Map<string,string>();
const refreshMerge=setupSkinMerge(
  ()=>{if(game.target==='live')void refreshInstalled();},
  slug=>vehicles.find(item=>item.slug===slug)?.name??mergeAircraftNames.get(slug)??slug,
  async ()=>{
    const {items}=await api<{items:Installed[]}>('installed',{target:'live'});
    mergeAircraftNames.clear();
    for(const item of items)for(const model of item.vehicles??[])mergeAircraftNames.set(model.slug,model.name);
    return items.map(item=>({...item,thumbnail:item.thumbnail||(item.post?(posts.find(post=>post.post_url===item.post)??favoritePosts[item.post])?.thumbnail_url:undefined)}));
  },
  post=>{
    let preview=installedPreviews.get('live:'+post);
    if(!preview){preview=api<string>('installed_preview',{post,target:'live'}).catch(()=> '');installedPreviews.set('live:'+post,preview);}
    return preview;
  },detail=>log('Merge: '+detail,false)
);
const pageOffsets=new Map<Page,number>();
function showPage(p:Page){
  const scroll=document.querySelector('main');
  if(view!==p){
    pageOffsets.set(view,scroll?.scrollTop??0);
    const detail=q<HTMLDialogElement>('details');
    if(detail.open)detail.close();
  }
  view=p;
  for(const name of ['browse','installed','merge','favorites','settings','about'])q(name).hidden=name!==p;
  qs('[data-nav]').forEach(x=>{x.classList.toggle('selected',x.dataset.nav===p); if(x.dataset.nav===p)x.setAttribute('aria-current','page');else x.removeAttribute('aria-current');});
  if(p==='installed'){renderInstalled();void refreshInstalled();}
  if(p==='merge')void refreshMerge();
  if(p==='favorites')renderFavorites();
  scroll?.scrollTo(0,pageOffsets.get(p)??0);
  if(p==='browse')queueFeedAuto();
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
  if(s.favorites){
    favorites=new Set(s.favorites);
    for(const p of posts)if(favorites.has(p.post_url))favoritePosts[p.post_url]=p;
  }
  installTargetPicker.value=s.target;
  installedTargetPicker.value=s.target;
  syncCopyControls();
  if(changed){
    ++installedLoading;
    installed=[];
    installedMap={};
    installedSelection.clear();
    selectionAnchor=undefined;
    text('installed-copy-result','');
    installedPreviews.clear();
    text('badge','0');
    renderInstalled();
    if(posts.length)drawFeed();
    if(view==='favorites')renderFavorites();
  }
  text('game-path',game.game||'No game folder selected.');
  text('skins-path',game.userskinsError||game.skins||'Choose your War Thunder folder first.');
  showFooterStatus();
  if(game.userskinsError){
    log(game.userskinsError);
    toast('UserSkins unavailable',game.userskinsError,true,8000);
  }
}

const missingVehicleId='Choose your vehicle here to see its skins.';
function feedState(value:string,kind:'info'|'error'='info'){
  q('feed-state').dataset.kind=kind;
  text('feed-state',value);
  if(kind==='error')q('feed-state').append(btn('Retry',()=>{
    feedState('');
    resetFeedAuto();
    if(hasMore)void getFeed(true);else void refreshFeed();
  }));
}
function drawConnection(){
  q('rail-dot').classList.toggle('online',hangar.online);
  text('rail-status',hangar.online?'Game connected':'Game not connected');
}
function drawVehicle(){
  const title=q('vehicle-title');
  title.textContent=vehicle?displayVehicleName(vehicle.name):tr('All vehicles');
  title.hidden=!title.textContent;
  text('vehicle-caption',vehicle?[nationName(vehicle.country),categoryLabel(vehicle.vehicle_type),vehicle.vehicle_class.replaceAll('_',' ')].filter(Boolean).join(' · ')||'Community skins for the selected vehicle':vehicleMode==='all'?'Browse WT Live without a vehicle filter.':hangar.slug?'Choose your vehicle from the catalog.':hangar.status==='no_vehicle_id'?missingVehicleId:hangar.online?'Select a vehicle in War Thunder or choose one here.':'Following your hangar when War Thunder connects.');
  const badges=q('hero-badges'), badgeKey=vehicle?.slug??'';
  if(badges.dataset.slug!==badgeKey){
    badges.dataset.slug=badgeKey;badges.replaceChildren();
    if(vehicle)badges.append(vehicleClassIcon(vehicle.vehicle_type,vehicle.vehicle_class),vehicleFlag(vehicle.country));
  }
  drawQuickVehicles();
  const pin=q<HTMLButtonElement>('pin-vehicle');
  pin.hidden=!vehicle;
  if(vehicle)labelVehiclePin(pin,vehicle);
  drawCockpitButton();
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
  q('all').hidden=vehicleMode==='all'||!vehicle;
  drawConnection();
  q('hangar-help').hidden=!hangar.online||vehicleMode!=='auto'||Boolean(vehicle)||matchPaused;
  text('hangar-advice',hangar.slug?
    'War Thunder reports a vehicle that TarmacWT could not match. Refresh the catalog in Settings or choose a vehicle manually.':
    'Check localhost:8111 for the vehicle name. If it’s missing, restart War Thunder and return to the hangar.');
  if(vehicle?.vehicle_type==='aircraft')warmAircraft(vehicle.slug,game.target);
  if(view==='installed'){
    if(libraryKind.value==='current')renderInstalled();
    else updateCurrentVehicleFilter();
  }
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
  if(manual)feedState('Checking War Thunder for a vehicle.');
  try {
    hangar=await api<Hangar>('hangar',{checkMatch:matchModeEnabled});
    const wasPaused=matchPaused||resumeFromIgnore;
    resumeFromIgnore=false;
    setMatchPaused(matchModeEnabled&&matchGuard.observe(hangar.inMatch,hangar.online));
    if(matchPaused)return;
    const missing=hangar.slug?0:++previousVehicleMissing;
    if(hangar.slug)previousVehicleMissing=0;
    if(vehicleMode==='auto'){
      if(hangar.slug&&(manual||wasPaused||!vehicle||previousHangar.slug!==hangar.slug)){
        vehicle=undefined;
        try {
          const slug=hangar.slug;
          const list=await loadCatalog();
          if(vehicleMode==='auto'&&hangar.slug===slug){
            vehicle=matchVehicle(slug,list);
            if(vehicle)rememberVehicle(vehicle);
          }
        } catch(e) {if(manual)error('Vehicle catalog unavailable',e);}
      }else if(!hangar.slug&&(manual||missing>=3))vehicle=undefined;
      if(wasPaused||vehicle?.slug!==previous||manual)void refreshFeed();
    }
    if(wasPaused&&vehicleMode!=='auto')void refreshFeed();
    if(wasPaused)resumeDesktopWork();
    if(wasPaused||manual||vehicle?.slug!==previous||previousHangar.online!==hangar.online||previousHangar.status!==hangar.status||previousHangar.slug!==hangar.slug)drawVehicle();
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
  q<HTMLInputElement>('vehicle-new-update').checked=false;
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
  stats.append(el('span','vehicle-count',v.live_indexed===false?'Not on WT Live yet':v.skin_count.toLocaleString()+(v.skin_count===1?' skin':' skins')));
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
  const updateOnly=q<HTMLInputElement>('vehicle-new-update').checked;
  const showMatches=Boolean(query||pickerCategory||pickerNation||rating||withSkins||updateOnly||sort!=='match');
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
    if(!showMatches){
      const updated=vehicles.filter(v=>v.game_update);
      if(updated.length){
        const block=el('section','vehicle-group');
        block.append(el('h3','vehicle-group-label','Spectre 35'),btn('See '+updated.length+' new vehicles',()=>{
          q<HTMLInputElement>('vehicle-new-update').checked=true;
          pickerLimit=24;drawPicker();q<HTMLInputElement>('vehicle-new-update').focus();
        },'ghost picker-more'));
        content.append(block);
      }
    }
    const items=filterVehicles(updateOnly?vehicles.filter(v=>v.game_update):vehicles,query,pickerCategory,pickerNation,{
      sort, ratings:vehicleRatings, rating:rating===''?undefined:Number(rating), withSkins
    });
    const count=Math.min(items.length,pickerLimit);
    text('catalog-state',showMatches?(items.length?items.length.toLocaleString()+(items.length===1?' vehicle':' vehicles'):'No vehicles found.'):'Search by name or use the filters to find a vehicle.');
    if(showMatches){
      group(updateOnly?'Spectre 35':'Results',items.slice(0,count),withPreview||updateOnly);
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
  for(const id of ['vehicle-sort','vehicle-br','vehicle-with-skins','vehicle-new-update']){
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
const runFeedPage=createFeedRequestGate();
let feedAutoLeft=autoFeedLimit,feedAutoTimer=0,feedAutoPaused=false;
let feedRequest={slug:'',query:'',sort:''};
function restrictiveFeed(){
  return pbr||skinStyle==='historical-only'||skinStyle==='anime-only'||skinStyle==='no-anime';
}
function feedNearEnd(){
  const sc=document.querySelector('main');
  if(!sc||!sc.clientHeight)return false;
  return q('grid').getBoundingClientRect().bottom-sc.getBoundingClientRect().bottom<250;
}
function feedCanPage(){
  return desktop&&!matchPaused&&view==='browse'&&shouldAutoPage({
    hasMore,busy:feedLoading,paused:feedAutoPaused,remaining:feedAutoLeft,nearEnd:feedNearEnd(),
    restrictive:restrictiveFeed(),visible:q('grid').childElementCount,
  });
}
function queueFeedAuto(){
  if(feedAutoTimer||!feedCanPage())return;
  const current=generation;
  feedAutoTimer=window.setTimeout(()=>{
    feedAutoTimer=0;
    if(current===generation&&feedCanPage())void getFeed(true,true);
  },120);
}
function resumeFeedAuto(){
  if(view!=='browse'||!feedNearEnd()||feedAutoPaused)return;
  if(feedAutoLeft===0)feedAutoLeft=autoFeedLimit;
  queueFeedAuto();
}
function resetFeedAuto(){
  window.clearTimeout(feedAutoTimer);
  feedAutoTimer=0;
  feedAutoLeft=autoFeedLimit;
  feedAutoPaused=false;
}
function updateFilterReset(){
  q('clear-filters').hidden=!query.value&&!pbr&&skinStyle==='all';
}
function refreshFeed(){
  if(matchPaused)return;
  window.clearTimeout(debounce);
  updateFilterReset();
  text('feed-ledger','WT Live');
  if(view==='browse'){
    if(skinDetails.open)skinDetails.close();
    document.querySelector('main')?.scrollTo(0,0);
  }else pageOffsets.delete('browse');
  generation++; posts=[]; selectedPage=-1; feedLoading=false; hasMore=false;
  resetFeedAuto();
  feedRequest={slug:vehicle?.slug??'',query:query.value,sort:sort.value};
  q('grid').removeAttribute('aria-busy');
  text('feed-loading','');
  q('more').hidden=true;
  if(!desktop){feedState('Open the Windows app to browse WT Live.');q('grid').replaceChildren();return;}
  return getFeed(false);
}
async function getFeed(append:boolean,automatic=false){
  if(matchPaused||feedLoading||(append&&!hasMore))return;
  const current=generation;
  const requested=feedRequest;
  const chosenStyle=skinStyle, chosenPbr=pbr;
  const grid=q('grid');
  const more=q<HTMLButtonElement>('more');
  const strict=restrictiveFeed();
  const valid=()=>!matchPaused&&current===generation&&(!automatic||view==='browse');
  let page=append?selectedPage+1:0;
  feedLoading=true;
  more.disabled=true;
  grid.setAttribute('aria-busy','true');
  text('feed-loading',append?'Loading more skins':'Loading skins');
  if(append){
    more.textContent=tr('Loading.');
  }else{
    feedState('');
    grid.replaceChildren(...Array.from({length:8},()=>{
      const skeleton=el('div','placeholder');
      skeleton.setAttribute('aria-hidden','true');
      skeleton.append(el('div','placeholder-art'),el('div','placeholder-title'),el('div','placeholder-byline'));
      return skeleton;
    }));
  }
  try{
    const known=new Set(posts.map(p=>p.post_url));
    const maxPages=strict||(!append&&chosenStyle==='historical-first')?autoFeedBatch:1;
    const batch=automatic?Math.min(maxPages,feedAutoLeft):maxPages;
    let shown=0, rendered=-2;
    for(let n=0;n<batch;n++,page++){
      const reply=await runFeedPage(valid,()=>api<{posts:Post[];hasMore:boolean}>('feed',{...requested,page}));
      if(current!==generation)return;
      if(!reply)break;
      if(feedAutoLeft>0)feedAutoLeft--;
      const fresh=reply.posts.filter(p=>{
        if(known.has(p.post_url))return false;
        known.add(p.post_url);return true;
      });
      posts=posts.concat(fresh); hasMore=reply.hasMore;selectedPage=page;
      const visible=browseStyle(fresh,chosenStyle,chosenPbr).length;
      shown+=visible;
      if(visible||!hasMore){drawFeed(!append&&n===0);rendered=page;}
      if(!hasMore||!valid()||(strict?shown>=8:stylePageHasMatch(fresh,chosenStyle,chosenPbr)))break;
    }
    for(const p of posts)if(favorites.has(p.post_url))favoritePosts[p.post_url]=p;
    persistence('favoritePosts',favoritePosts);
    if(rendered!==selectedPage)drawFeed(!append&&selectedPage<=0);
    log('Loaded '+posts.length.toLocaleString()+' skins from WT Live');
  }catch(e){
    if(current!==generation)return;
    feedAutoPaused=true;
    if(posts.length)drawFeed();else grid.replaceChildren();
    feedState(append?'Could not load more skins. Try again.':'Could not load WT Live. Use Refresh to try again.','error');
    log('WT Live: '+escapeError(e),false);
  }finally{
    if(current===generation){
      feedLoading=false;
      grid.removeAttribute('aria-busy');
      text('feed-loading','');
      more.disabled=false;
      more.textContent=tr('Load more');
      more.hidden=!hasMore;
      queueFeedAuto();
    }
  }
}
function redrawFeedFilter(){
  updateFilterReset();
  if(feedLoading||selectedPage<0||query.value!==feedRequest.query){void refreshFeed();return;}
  resetFeedAuto();
  drawFeed();
  queueFeedAuto();
}
let favoritesWrite=Promise.resolve();
function saveFavorites(){
  const urls=[...favorites];
  persistence('favoritePosts',favoritePosts);
  favoritesWrite=favoritesWrite.then(()=>api<void>('favorites',{urls}))
    .catch(e=>error('Favorite could not be saved',e));
}
function toggledFavorite(p:Post){
  if(favorites.has(p.post_url)){favorites.delete(p.post_url);delete favoritePosts[p.post_url];}
  else { favorites.add(p.post_url);favoritePosts[p.post_url]=p; }
  saveFavorites();
  if(view==='favorites')renderFavorites();
  if(posts.length)drawFeed();
}
function image(src:string,cls=''){const img=el('img',cls);img.src=src;img.alt='';img.onerror=()=>img.remove();return img;}
function localMatches(p:Post){
  // A similar title alone cannot identify a user's files for deletion.
  return installedMap[p.post_url]??[];
}
const compactCardCount=new Intl.NumberFormat(language,{notation:'compact',maximumFractionDigits:1});
const exactCardCount=new Intl.NumberFormat(language);
const cardDownloadPlural=new Intl.PluralRules(language);
function paintCardState(c:HTMLElement,p:Post){
  const favorite=favorites.has(p.post_url);
  const favoriteLabel=tr(favorite?'Remove favorite':'Add favorite');
  const star=c.querySelector<HTMLButtonElement>('.star')!;
  star.classList.toggle('active',favorite);
  star.setAttribute('aria-pressed',String(favorite));
  star.setAttribute('aria-label',favoriteLabel+' '+p.title);
  star.title=favoriteLabel;
  const installed=localMatches(p).length>0;
  const status=c.querySelector<HTMLElement>('.card-installed')!;
  status.hidden=!installed;
  const isBusy=downloading.has(p.post_url)||pendingDeletes.has(p.post_url);
  const download=c.querySelector<HTMLButtonElement>('.install:not(.btn-delete)')!;
  const label=tr(installed?'Re-download and install':'Download and install');
  download.classList.toggle('redownload',installed);
  const icon=download.querySelector('use');
  const href='#icon-'+(installed?'refresh':'download');
  if(icon?.getAttribute('href')!==href)icon?.setAttribute('href',href);
  download.title=label;
  download.setAttribute('aria-label',label+' '+p.title);
  download.disabled=!p.download_url||isBusy;
  const remove=c.querySelector<HTMLButtonElement>('.btn-delete')!;
  remove.hidden=!installed;
  remove.disabled=!installed||isBusy;
  if(comparing)paintCompareCard(c,p);
}
function card(p:Post){
  const c=el('article','card');
  const art=el('div','card-art');
  const choose=(button:HTMLElement)=>comparing&&view==='browse'?togglePick(p):details(p,button);
  const thumb=btn('',()=>choose(thumb),'thumb');
  thumb.setAttribute('aria-label',tr('View skin')+' · '+p.title);
  thumb.append(glyph('image'),el('span','','No preview'));
  if(p.thumbnail_url){const i=image(p.thumbnail_url);i.loading='lazy';thumb.append(i);}
  const star=iconButton('star','Add favorite',()=>toggledFavorite(p),'star',true);
  const marker=el('span','compare-mark');
  marker.hidden=true;
  marker.setAttribute('aria-hidden','true');
  art.append(thumb,star,marker);
  if(p.images?.length>1){
    const photos=el('span','photo-count',String(p.images.length));
    photos.prepend(glyph('photos'));
    art.append(photos);
  }
  const body=el('div','card-body');
  const heading=el('div','card-heading');
  const title=btn(p.title,()=>choose(title),'card-title');
  title.title=p.title;
  heading.append(title);
  const status=el('span','card-installed');
  status.title=tr('Installed');
  status.setAttribute('role','img');
  status.setAttribute('aria-label',status.title);
  status.append(glyph('check'));
  heading.append(status);
  const caption=el('div','card-caption');
  const byline=el('div','meta card-byline');
  const creator=p.creator?.trim()??'';
  if(creator){
    const author=el('span','card-author',creator);
    author.title=creator;
    byline.append(author);
  }
  if(Number.isFinite(p.download_count)&&p.download_count>=0){
    const count=Math.floor(p.download_count),word=language==='ru'
      ?(cardDownloadPlural.select(count)==='one'?'скачивание':cardDownloadPlural.select(count)==='few'?'скачивания':'скачиваний')
      :count===1?'download':'downloads';
    const downloadCount=el('span','card-count',compactCardCount.format(count));
    downloadCount.prepend(glyph('download'));
    downloadCount.setAttribute('aria-label',exactCardCount.format(count)+' '+word);
    downloadCount.title=exactCardCount.format(count)+' '+word;
    if(creator){
      const separator=el('span','card-dot','·');
      separator.setAttribute('aria-hidden','true');
      byline.append(separator);
    }
    byline.append(downloadCount);
  }
  const actions=el('div','card-actions');
  const download=iconButton('download','Download and install',()=>void installOnline(p),'ghost install',true);
  const remove=iconButton('delete','Delete installed copy',()=>void deletePost(p),'ghost install btn-delete',true);
  remove.setAttribute('aria-label',remove.title+' '+p.title);
  actions.append(download,remove);
  caption.append(byline,actions);
  body.append(heading,caption);
  c.append(art,body,makeTransfer(p.post_url,'card-transfer'));
  paintCardState(c,p);
  return c;
}
function drawFeed(animate=false){
  const filtered=browseStyle(posts,skinStyle,pbr);
  if(view==='browse'&&skinDetails.open&&!filtered.some(item=>item.post_url===skinDetails.dataset.post))skinDetails.close();
  text('feed-ledger',posts.length?filtered.length+' shown \u00b7 '+(vehicle?displayVehicleName(vehicle.name):tr('All vehicles')):'WT Live');
  feedState(filtered.length?'':hasMore?(feedAutoLeft>0&&!feedAutoPaused?'Loading more skins':'No matches on this page. Load more or change the filters.'):vehicle?.live_indexed===false?'This vehicle is new. WT Live has not listed its skins yet.':'No skins match these filters.');
  reconcileGallery(q('grid'),filtered,post=>post.post_url,(post,index)=>{
    const node=card(post);
    if(animate&&index<12){
      node.classList.add('arrive');
      node.style.setProperty('--order',String(index));
    }
    return node;
  },paintCardState,document.querySelector('main'));
  if(comparing)updateComparison();
}
function renderFavorites(){
  const target=q('favorite-list');target.replaceChildren();
  q('favorite-search').hidden=!favorites.size;
  if(!favorites.size)favoriteQuery.value='';
  const terms=searchTerms(favoriteQuery.value);
  if(!favorites.size){target.append(el('p','muted','Star a skin to save it here.'));return;}
  for(const url of favorites){
    const p=favoritePosts[url];
    if(!matchesTerms(terms,[p?.title,p?.creator,p?.file_name,p?.description,p?.vehicle_slug,url]))continue;
    if(p){target.append(card(p));continue;}
    const r=el('div','panel');r.append(el('p','muted','Saved WT Live post'),btn('Open post',()=>void openPost(url)),btn('Remove',()=>{
      favorites.delete(url);saveFavorites();renderFavorites();
    }));target.append(r);
  }
  if(!target.childElementCount)target.append(el('p','muted','No matching favorites.'));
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

let viewerGallery:Pick<Gallery,'images'|'title'|'index'|'select'>|undefined;
let detailGallery:Gallery|undefined;
function galleryFor(p:Post,initial=0,onSelect?:(n:number)=>void){
  const images=p.images?.length?p.images:p.thumbnail_url?[p.thumbnail_url]:[];
  if(!images.length)return;
  return makeGallery(p.title,images,initial,{
    button:iconButton,translate:tr,
    enlarge(gallery,origin){
      if(imageViewer.open||matchPaused)return;
      viewerGallery=gallery;
      showPreview(imageViewer,origin);
      changeViewerImage(0);
    }
  },onSelect);
}

function changeViewerImage(direction:number){
  const gallery=viewerGallery;
  if(!gallery)return;
  const {images,title}=gallery;
  const index=previewIndex(gallery.index+direction,images.length);
  if(gallery.index!==index)gallery.select(index);
  q('viewer-pagination').hidden=images.length<2;
  text('viewer-count',(index+1)+' / '+images.length);
  const art=q<HTMLImageElement>('image-viewer-art');
  art.alt=title+' · '+(index+1);
  q('viewer-error').hidden=true;
  art.hidden=false;
  loadPreview(art,images[index],()=>{art.hidden=true;q('viewer-error').hidden=false;});
}

const comparison=q<HTMLDialogElement>('comparison');
const comparePicks=new Map<string,Post>();
let comparing=false;
function paintCompareCard(node:HTMLElement,p:Post){
  const enabled=comparing&&node.parentElement===q('grid');
  const picked=comparePicks.has(p.post_url);
  node.classList.toggle('picked',enabled&&picked);
  const mark=node.querySelector<HTMLElement>('.compare-mark')!;
  mark.hidden=!enabled;
  mark.replaceChildren(glyph(picked?'check':'compare'));
  for(const button of node.querySelectorAll('button.thumb,button.card-title')){
    if(enabled)button.setAttribute('aria-pressed',String(picked));
    else button.removeAttribute('aria-pressed');
  }
}
function updateComparison(){
  q('compare-mode').setAttribute('aria-pressed',String(comparing));
  q('compare-tray').hidden=!comparing;
  text('compare-status',comparePicks.size===0?'Select two skins to compare.':comparePicks.size===1?'Choose one more skin.':'');
  q<HTMLButtonElement>('compare-open').disabled=comparePicks.size!==2;
  q('compare-picks').replaceChildren(...Array.from(comparePicks.values(),post=>{
    const button=iconButton('close',post.title,()=>togglePick(post));
    button.setAttribute('aria-label',tr('Remove')+' '+post.title);
    return button;
  }));
  const byUrl=new Map(posts.map(p=>[p.post_url,p]));
  for(const node of q('grid').querySelectorAll<HTMLElement>('[data-gallery-key]')){
    const p=byUrl.get(node.dataset.galleryKey!);
    if(p)paintCompareCard(node,p);
  }
}
function setComparing(enabled:boolean){
  comparing=enabled;
  if(enabled&&skinDetails.open)skinDetails.close();
  comparePicks.clear();
  updateComparison();
}
function togglePick(p:Post){
  if(comparePicks.has(p.post_url))comparePicks.delete(p.post_url);
  else if(comparePicks.size<2)comparePicks.set(p.post_url,p);
  else {q('compare-open').focus();return;}
  updateComparison();
  if(comparePicks.size===2)openComparison();
}
function openComparison(){
  if(comparison.open||comparePicks.size!==2)return;
  const pair=q('compare-pair');
  pair.replaceChildren();
  for(const post of comparePicks.values()){
    const column=el('article','compare-skin');
    const heading=el('h3','',post.title);
    heading.title=post.title;
    const info=[post.creator,post.file_size?fmt(post.file_size):'',post.pbr_ready?'PBR':'',post.publication_date].filter(Boolean).join(' · ');
    const gallery=galleryFor(post);
    const open=iconButton('arrowRight','View skin',()=>{
      comparison.close();
      setComparing(false);
      const origin=Array.from(q('grid').querySelectorAll<HTMLElement>('[data-gallery-key]'))
        .find(node=>node.dataset.galleryKey===post.post_url)?.querySelector<HTMLElement>('.thumb');
      details(post,origin??undefined);
      if(gallery?.index)detailGallery?.select(gallery.index);
    });
    column.append(heading,el('p','muted',info),gallery?.element??el('p','gallery-unavailable','No preview'),open);
    pair.append(column);
  }
  showPreview(comparison,q('compare-open'));
}
q('compare-mode').onclick=()=>setComparing(!comparing);
q('compare-open').onclick=openComparison;
q('compare-close').onclick=()=>comparison.close();
q('compare-cancel').onclick=()=>setComparing(false);
comparison.addEventListener('close',()=>{if(!comparison.open)q('compare-pair').replaceChildren();});
useBackdropDismiss(comparison);

let ownedViewerUrl:string|undefined;
let ownedViewerInsetUrl:string|undefined;
function showImageSource(source:string|Blob,label:string,origin:HTMLElement,inset?:Blob){
  const viewer=q<HTMLDialogElement>('image-viewer');
  if(viewer.open||matchPaused)return;
  const art=q<HTMLImageElement>('image-viewer-art');
  if(ownedViewerUrl)URL.revokeObjectURL(ownedViewerUrl);
  ownedViewerUrl=typeof source==='string'?undefined:URL.createObjectURL(source);
  art.alt=label;
  art.src=ownedViewerUrl??String(source);
  if(inset){
    const photo=el('img','image-viewer-cockpit-inset');
    photo.alt=tr('Uploaded cockpit photo');
    ownedViewerInsetUrl=URL.createObjectURL(inset);
    photo.src=ownedViewerInsetUrl;
    photo.onerror=()=>photo.remove();
    viewer.append(photo);
  }
  showPreview(viewer,origin);
}

type CockpitSelection={folder:string;aircraft:string;name:string;overrides:boolean};
type CockpitInspection=Omit<CockpitSelection,'folder'>&{variants?:string[]};
let cockpitLaunchBusy=false;

const {warmAircraft,previewInstalled,previewPost:showAircraftPost}=setupAircraftPreview(
  ()=>({root:game.game,paused:matchPaused,target:game.target}),findCockpitBases,aircraftTitle,fmt
);
function previewPost(post:Post){
  const target=game.target;
  const detail=q<HTMLDialogElement>('details');
  const current=()=>view==='browse'&&detail.open&&detail.dataset.post===post.post_url&&game.target===target&&!switchingGame&&!matchPaused;
  const control=(selector:string)=>detail.querySelector<HTMLButtonElement>(selector);
  const local=localMatches(post).length>0;
  return showAircraftPost(post,target==='live'?localMatches(post):[],{
    download:post.download_url?{
      label:local?'Re-download skin':'Download & install',
      canRun:()=>current()&&!downloading.has(post.post_url)&&!pendingDeletes.has(post.post_url)&&!!control('.download-action')&&!control('.download-action')!.disabled,
      run:()=>{void installOnline(post,target);}
    }:undefined,
    edit:control('.cockpit-edit-action')?{
      label:'Edit cockpit',
      canRun:()=>current()&&!cockpitLaunchBusy&&!downloading.has(post.post_url)&&!pendingDeletes.has(post.post_url)&&game.available?.live!==false&&!!control('.cockpit-edit-action')&&!control('.cockpit-edit-action')!.disabled,
      run:choice=>{const b=control('.cockpit-edit-action');if(b)void editPostCockpit(post,b,choice.aircraft);}
    }:undefined,
  });
}
function isAircraftPost(p:Post){
  if(view!=='browse'||!desktop)return false;
  const slug=p.vehicle_slug;
  const known=(slug&&(vehicles.find(v=>v.slug===slug)||(vehicle?.slug===slug?vehicle:undefined))) || (!slug?vehicle:undefined);
  return !known||known.vehicle_type==='aircraft';
}

function aircraftTitle(slug:string){
  const name=vehicles.find(v=>v.slug===slug)?.name??mergeAircraftNames.get(slug)??installed.flatMap(item=>item.vehicles).find(v=>v.slug===slug)?.name;
  return name?displayVehicleName(name):slug;
}

function chooseCockpitBase(choices:CockpitSelection[]):Promise<CockpitSelection|undefined>{
  if(choices.length===1)return Promise.resolve(choices[0]);
  const modal=el('dialog','cockpit-base-picker');
  modal.setAttribute('aria-label',tr('Choose cockpit to edit'));
  const head=el('header','dialog-head');
  head.append(el('h2','','Choose cockpit to edit'),iconButton('close','Close',()=>modal.close(),'ghost',true));
  modal.append(head,el('p','muted','This download contains more than one aircraft or skin.'));
  const rows=el('div','cockpit-base-rows');
  let chosen:CockpitSelection|undefined;
  for(const [index,item] of choices.entries()){
    const row=btn('',()=>{chosen=item;modal.close();},'ghost cockpit-base-row');
    row.append(el('strong','wt-name',aircraftTitle(item.aircraft)),el('small','muted',item.name));
    if(index===0){
      const tip=el('span','cockpit-base-recommendation');
      tip.append(glyph('arrowRight'),el('span','','The first option is usually the right one.'));
      row.append(tip);
    }
    rows.append(row);
  }
  modal.append(rows);
  document.body.append(modal);
  return new Promise(resolve=>{
    modal.addEventListener('close',()=>{modal.remove();resolve(chosen);},{once:true});
    modal.showModal();
  });
}

async function findCockpitBases(folders:string[],hint?:string):Promise<CockpitSelection[]>{
  const catalog=hint&&vehicle?.slug===hint?[vehicle,...vehicles]:await loadCatalog().catch(()=>vehicles);
  const known=new Map(catalog.map(v=>[v.slug,v.vehicle_type]));
  const results=await Promise.allSettled([...new Set(folders)].map(async folder=>{
    const found=await invoke<CockpitInspection>('inspect_skin_cockpit',{folder,slug:null});
    return [...new Set([found.aircraft,...(found.variants??[])])].filter(slug=>slug && (!known.has(slug)||known.get(slug)==='aircraft')).map(aircraft=>({...found,aircraft,folder}));
  }));
  const choices=results.flatMap(result=>result.status==='fulfilled'?result.value:[]);
  if(!choices.length){
    const first=results.find(result=>result.status==='rejected');
    if(first?.status==='rejected')throw first.reason;
    throw new Error('No editable aircraft skin was found in the selected folder.');
  }
  const exact=hint?choices.filter(item=>item.aircraft===hint):[];
  return exact.length?exact:choices;
}

type InstalledCockpitMode='edit'|'reset'|'add';

function chooseInstalledCockpitMode(name:string,hasProject:boolean):Promise<InstalledCockpitMode|null>{
  const modal=el('dialog','cockpit-base-picker cockpit-mode-picker');
  modal.setAttribute('aria-labelledby','cockpit-mode-title');
  const title=el('h2','','Edit cockpit');title.id='cockpit-mode-title';
  const head=el('header','dialog-head');
  head.append(title,iconButton('close','Close',()=>modal.close(),'ghost',true));
  modal.append(head,el('p','muted',name));
  const rows=el('div','cockpit-base-rows');
  let chosen:InstalledCockpitMode|null=null;
  const options:Array<[InstalledCockpitMode,string,string,string]>=[
    ['edit','Edit existing','Move, resize or adjust the photos you saved.','cockpit-edit'],
    ['reset','Start new','Start from the stock cockpit. Your exterior stays as it is.','refresh'],
    ['add','Add more photos',hasProject?'Keep your current photos and add new ones.':'Keep the current cockpit as a background and add new photos.','image']
  ];
  for(const [key,label,description,icon] of options){
    if(key==='edit'&&!hasProject)continue;
    const row=el('button','ghost cockpit-mode-choice') as HTMLButtonElement;
    row.type='button';
    const copy=el('span','cockpit-mode-copy');
    copy.append(el('strong','',label),el('small','muted',description));
    row.append(glyph(icon),copy);
    row.onclick=()=>{chosen=key;modal.close();};
    rows.append(row);
  }
  modal.append(rows,el('p','muted cockpit-mode-note','Saving updates this skin. It does not create another copy.'));
  document.body.append(modal);
  return new Promise(resolve=>{
    modal.addEventListener('close',()=>{modal.remove();resolve(chosen);},{once:true});
    modal.showModal();
  });
}

async function readInstalledCockpitProject(folder:string,slug:string):Promise<unknown>{
  const result=await invoke<ArrayBuffer|number[]>('read_cockpit_project',{folder,slug});
  const data=result instanceof ArrayBuffer?new Uint8Array(result):Uint8Array.from(result);
  return data.byteLength?JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data)):undefined;
}

async function launchSkinCockpit(folders:string[],hint:string|undefined,stillHere:()=>boolean,beforeOpen:()=>void,finishStage?:(saved?:string)=>Promise<void>,installedEdit=false){
  const choices=await findCockpitBases(folders,hint);
  if(!stillHere())return;
  const chosen=await chooseCockpitBase(choices);
  if(!chosen||!stillHere())return;
  const verified=await invoke<CockpitInspection>('inspect_skin_cockpit',{folder:chosen.folder,slug:chosen.aircraft});
  if(!stillHere())return;
  if(verified.aircraft!==chosen.aircraft)throw new Error('The skin aircraft changed. Rescan and try again.');
  let mode:InstalledCockpitMode|undefined;
  let project:unknown;
  if(verified.overrides){
    project=await readInstalledCockpitProject(chosen.folder,chosen.aircraft);
    if(!stillHere())return;
    if(installedEdit){
      const layers=(project as {layers?:unknown}|undefined)?.layers;
      const selected=await chooseInstalledCockpitMode(verified.name,Array.isArray(layers)&&layers.length>0);
      if(!selected||!stillHere())return;
      mode=selected;
      if(mode==='reset')project=undefined;
    }
  }
  const editor=await import('./cockpit-editor');
  if(!stillHere())return;
  beforeOpen();
  const options={folder:chosen.folder,name:verified.name,overrides:verified.overrides,mode,project,
    finishStage,
    onSaved:()=>{if(game.target==='live')void refreshInstalled();}
  };
  await editor.showCockpitEditor(chosen.aircraft,aircraftTitle(chosen.aircraft),options,detail=>log(detail,false));
}

async function editInstalledCockpit(item:Installed,button:HTMLButtonElement,hint?:string){
  if(cockpitLaunchBusy||!desktop||switchingGame||game.target!=='live')return;
  cockpitLaunchBusy=true;button.disabled=true;
  const previous=Array.from(button.childNodes);
  button.textContent=tr('Opening cockpit…');
  try{
    const aircraft=item.vehicles.filter(v=>v.vehicle_type==='aircraft');
    await launchSkinCockpit([item.id],hint??(aircraft.length===1?aircraft[0].slug:undefined),
      ()=>view==='installed'&&game.target==='live',()=>{},undefined,true);
  }catch(e){error('Could not open cockpit editor',e);}
  finally{cockpitLaunchBusy=false;button.disabled=false;button.replaceChildren(...previous);}
}

async function editPostCockpit(p:Post,button:HTMLButtonElement,hint?:string){
  if(cockpitLaunchBusy||!isAircraftPost(p)||switchingGame||downloading.has(p.post_url)||pendingDeletes.has(p.post_url))return;
  const dialog=q<HTMLDialogElement>('details');
  const stillHere=()=>view==='browse'&&dialog.open&&dialog.dataset.post===p.post_url;
  if(!stillHere())return;
  cockpitLaunchBusy=true;button.disabled=true;
  let closedForEditor=false;
  let stage:string|undefined;
  const finishStage=async(saved?:string)=>{
    if(!stage)return;
    const token=stage;stage=undefined;
    try{await api('finish_cockpit_stage',{stage:token,saved});}
    catch(e){log('Could not finish temporary cockpit download: '+escapeError(e),false);}
  };
  try{
    button.textContent=tr('Opening cockpit…');
    const index=game.target==='live'?installedMap:(await api<{manifest:Record<string,string[]>}>('installed',{target:'live'})).manifest;
    if(!stillHere())return;
    let paths=index[p.post_url]??[];
    if(!paths.length){
      button.textContent=tr('Downloading for cockpit editor…');
      const downloaded=await installOnline(p,'live',true);
      stage=downloaded?.stage;
      if(!stage||!downloaded?.names.length||!stillHere())return;
      paths=downloaded.names;
    }
    await launchSkinCockpit(paths,hint??p.vehicle_slug,stillHere,()=>{closedForEditor=true;dialog.close();},stage?finishStage:undefined);
  }catch(e){await finishStage();error('Could not open cockpit editor',e);}
  finally{
    if(!closedForEditor)await finishStage();
    cockpitLaunchBusy=false;
    if(!closedForEditor&&stillHere())details(p);
  }
}

let browseDialogReturn:{
  post:string;generation:number;origin:HTMLElement;scrollTop:number;offset:number;viaThumb:boolean;
}|undefined;

function saveBrowseDialogReturn(p:Post,origin?:HTMLElement){
  browseDialogReturn=undefined;
  const card=origin?.closest<HTMLElement>('#grid [data-gallery-key]');
  const scroller=document.querySelector('main');
  if(view!=='browse'||!origin||!card||!scroller)return;
  browseDialogReturn={
    post:p.post_url,generation,origin,scrollTop:scroller.scrollTop,
    offset:galleryScrollOffset(scroller,card),viaThumb:origin.matches('.thumb'),
  };
}

function restoreBrowseDialogReturn(){
  const returning=browseDialogReturn;
  browseDialogReturn=undefined;
  if(!returning)return;
  if(view!=='browse'||generation!==returning.generation||q<HTMLDialogElement>('details').open)return;
  const scroller=document.querySelector('main');
  if(!scroller)return;
  const card=Array.from(q('grid').children).find((node):node is HTMLElement=>
    node instanceof HTMLElement&&node.dataset.galleryKey===returning.post);
  const opener=card?.contains(returning.origin)?returning.origin:
    card?.querySelector<HTMLElement>(returning.viaThumb?'.thumb':'.card-title');
  (opener??query).focus({preventScroll:true});
  if(card)restoreGalleryOffset(scroller,card,returning.offset);
  else scroller.scrollTop=returning.scrollTop;
}
function stepPost(direction:number){
  const current=skinDetails.dataset.post;
  const list=browseStyle(posts,skinStyle,pbr);
  const index=list.findIndex(post=>post.post_url===current);
  const next=list[previewIndex(index+direction,list.length)];
  if(index<0||!next||next.post_url===current)return;
  const card=Array.from(q('grid').children).find((node):node is HTMLElement=>
    node instanceof HTMLElement&&node.dataset.galleryKey===next.post_url);
  const origin=card?.querySelector<HTMLElement>('.thumb');
  if(!card||!origin)return;
  card.scrollIntoView({block:'nearest'});
  details(next,origin);
  skinDetails.querySelector<HTMLButtonElement>(direction===1?'.next-post':'.previous-post')?.focus({preventScroll:true});
}
function details(p:Post,origin?:HTMLElement){
  const container=q('detail-content');
  const dialog=q<HTMLDialogElement>('details');
  const samePost=dialog.open&&dialog.dataset.post===p.post_url;
  const docked=view==='browse'&&window.innerWidth>=1040;
  if(dialog.open&&dialog.matches(':modal')===docked)dialog.close();
  if(!dialog.open)(docked?document.querySelector('.skin-inspector')!:document.body).append(dialog);
  const previousScroll=samePost?container.querySelector('.detail-scroll')?.scrollTop??0:0;
  const active=samePost&&container.contains(document.activeElement)?(document.activeElement as HTMLElement).getAttribute('aria-label'):null;
  const previousImage=samePost?Number(dialog.dataset.image??0):0;
  container.replaceChildren();
  container.classList.toggle('inspector-swap',docked&&!samePost);

  const top=el('header','dialog-head detail-heading'), title=el('div');
  const heading=el('h2','',p.title);
  heading.id='detail-title';heading.title=p.title;
  const byline=[p.creator,p.file_size?fmt(p.file_size):'',p.pbr_ready?'PBR':'',p.publication_date].filter(Boolean).join(' · ');
  title.append(heading);
  if(byline)title.append(el('p','detail-byline',byline));
  top.append(title);
  const navigation=el('div','post-nav');
  if(view==='browse'&&q('grid').childElementCount>1){
    const previous=iconButton('arrowLeft','Previous skin',()=>stepPost(-1),'ghost previous-post',true);
    const next=iconButton('arrowRight','Next skin',()=>stepPost(1),'ghost next-post',true);
    previous.title+=' (K)';next.title+=' (J)';
    navigation.append(previous,next);
  }
  navigation.append(iconButton('close','Close',()=>dialog.close(),'ghost close',true));
  top.append(navigation);

  const content=el('div','detail-scroll');
  detailGallery=galleryFor(p,previousImage,index=>{dialog.dataset.image=String(index);});
  if(detailGallery)content.append(detailGallery.element);
  else content.append(el('p','gallery-unavailable','No preview'));
  if(p.likes||p.download_count){
    const stats=el('div','post-stats');
    for(const [label,value] of [['Downloads',p.download_count],['Likes',p.likes]] as const){
      if(value!=null)stats.append(el('span','',exactCardCount.format(value)+' '+tr(label).toLowerCase()));
    }
    content.append(stats);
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
  actions.append(d);
  if(desktop&&isAircraftPost(p)){
    const preview=iconButton('cockpit-3d','3D preview',()=>void previewPost(p),'ghost airframe-action');
    preview.disabled=(!local&&!p.download_url)||downloading.has(p.post_url)||pendingDeletes.has(p.post_url);
    preview.title=tr(local?'Preview installed skin':'Download for preview only')+(!local&&p.file_size?' · '+fmt(p.file_size):'');
    actions.append(preview);
    if(p.vehicle_slug)warmAircraft(p.vehicle_slug,game.target);
  }
  if(isAircraftPost(p)&&(p.download_url||local)){
    const edit=iconButton('cockpit-edit','Edit cockpit',()=>void editPostCockpit(p,edit),'ghost cockpit-edit-action');
    edit.disabled=cockpitLaunchBusy||downloading.has(p.post_url)||pendingDeletes.has(p.post_url)||game.available?.live===false;
    edit.title=tr('Open this skin in the Live cockpit editor');
    actions.append(edit);
  }
  actions.append(favorite,iconButton('external','Open on WT Live',()=>void openPost(p.post_url)));
  if(local){
    const remove=iconButton('delete','Delete installed copy',()=>void deletePost(p),'ghost btn-delete');
    remove.disabled=downloading.has(p.post_url)||pendingDeletes.has(p.post_url);
    actions.append(remove);
  }
  dialog.dataset.post=p.post_url;
  const footer=el('div','detail-footer');
  footer.append(actions,makeTransfer(p.post_url,'detail-transfer'));
  container.append(top,content,footer);
  if(origin&&!samePost)saveBrowseDialogReturn(p,origin);
  for(const button of q('grid').querySelectorAll<HTMLButtonElement>('.card-title[aria-current]'))button.removeAttribute('aria-current');
  if(docked)Array.from(q('grid').children).find(node=>(node as HTMLElement).dataset.galleryKey===p.post_url)?.querySelector('.card-title')?.setAttribute('aria-current','true');
  if(!dialog.open){
    if(docked){
      dialog.show();
      const saved=browseDialogReturn;
      const card=origin?.closest<HTMLElement>('[data-gallery-key]');
      const scroller=document.querySelector('main');
      if(saved&&card&&scroller){
        // Keep the header in view when only the toolbar wraps to another line.
        if(saved.scrollTop===0&&card.getBoundingClientRect().top===q('grid').firstElementChild?.getBoundingClientRect().top)scroller.scrollTop=0;
        else restoreGalleryOffset(scroller,card,saved.offset);
      }
      origin?.focus({preventScroll:true});
    }
    else showPreview(dialog,origin);
  }
  if(active){
    Array.from(container.querySelectorAll('button')).find(node=>node.getAttribute('aria-label')===active&&!node.disabled)?.focus({preventScroll:true});
  }
  if(docked)fitInspector();
  content.scrollTop=previousScroll;
}
function removable(item:Installed){
  return !item.post||!downloading.has(item.post);
}

function paintInstalledSelection(){
  const available=visibleInstalled.filter(removable);
  retainVisible(installedSelection,available);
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
  text('installed-selection',selected.length?tr(selected.length+' selected')+' · '+fmt(selected.reduce((n,item)=>n+item.size,0)):'');
  const selectableIds=new Set(available.map(item=>item.id));
  for(const checkbox of q('installed-list').querySelectorAll<HTMLInputElement>('.installed-check')){
    checkbox.checked=installedSelection.has(checkbox.value);
    checkbox.disabled=busy||!selectableIds.has(checkbox.value);
    checkbox.closest('.installed-row')?.classList.toggle('is-selected',checkbox.checked);
  }
}

const pendingArtwork=new WeakMap<Element,()=>void>();
const artworkObserver=new IntersectionObserver(entries=>{
  for(const entry of entries){
    if(!entry.isIntersecting)continue;
    artworkObserver.unobserve(entry.target);
    if(entry.target.isConnected)pendingArtwork.get(entry.target)?.();
    pendingArtwork.delete(entry.target);
  }
},{root:document.querySelector('main'),rootMargin:'320px'});
function installedArtwork(item:Installed){
  const media=el('div','installed-art');
  pendingArtwork.set(media,()=>loadInstalledArtwork(item,media));
  artworkObserver.observe(media);
  return media;
}
function loadInstalledArtwork(item:Installed,media:HTMLElement){
  const firstVehicle=item.vehicles[0];
  const fallback=firstVehicle&&firstVehicle.vehicle_type!=='aircraft'?vehicleClassIcon(firstVehicle.vehicle_type,firstVehicle.vehicle_class):glyph('image');
  media.append(fallback);
  function showZoomable(preview:HTMLImageElement,source:string|Blob,loadInset?:()=>Promise<Blob|undefined>){
    const zoom=btn('',()=>{},'gallery-zoom installed-zoom');
    const label=tr('Enlarge preview')+': '+item.title;
    zoom.title=label;
    zoom.setAttribute('aria-label',label);
    zoom.append(preview);
    let waiting=false;
    zoom.onclick=async()=>{
      if(waiting)return;
      waiting=true;
      try{
        const inset=loadInset?await loadInset().catch(()=>undefined):undefined;
        if(!zoom.isConnected||matchPaused||imageViewer.open)return;
        if(typeof source==='string'&&preview.classList.contains('installed-thumbnail')){
          viewerGallery={
            images:known&&known.images?.length?known.images:[source],
            title:item.title,index:0,select(i){this.index=i;}
          };
          showPreview(imageViewer,zoom);
          changeViewerImage(0);
        }else showImageSource(source,preview.alt||item.title,zoom,inset);
      }finally{waiting=false;}
    };
    media.replaceChildren(zoom);
  }
  function showVehicle(src:string){
    if(!src)return;
    const preview=el('img','installed-render');
    preview.alt='';
    preview.decoding='async';
    preview.onload=()=>{if(!media.dataset.thumbnail)showZoomable(preview,src);};
    preview.src=src;
  }
  const post=item.post;
  const known=post&&(posts.find(p=>p.post_url===post)??favoritePosts[post]);
  const thumbnail=item.thumbnail||(known?known.thumbnail_url:'');
  if(!thumbnail&&firstVehicle)showVehicle(artUrl(firstVehicle.slug));
  if(thumbnail)showPost(thumbnail);
  else if(post){
    let preview=installedPreviews.get(post);
    if(!preview){
      preview=api<string>('installed_preview',{post,target:game.target}).catch(()=> '');
      installedPreviews.set(post,preview);
    }
    void preview.then(src=>{if(src&&media.isConnected)showPost(src);});
  }
  function showPost(src:string){
    const preview=el('img','installed-thumbnail');
    preview.alt='';
    preview.decoding='async';
    preview.onerror=()=>{if(firstVehicle&&thumbnail&&media.isConnected)showVehicle(artUrl(firstVehicle.slug));};
    preview.onload=()=>{if(media.dataset.localCockpit)return;media.dataset.thumbnail='true';showZoomable(preview,(known?known.images?.[0]:undefined)||src);};
    preview.src=src;
  }
  if(game.target==='live'&&item.kind==='folder'&&(item.cockpitAircraft?.length||/-cockpit-photo(?:-\d+)?$/i.test(item.id)||item.id.startsWith('Cockpit + '))){
    const showCockpitShot=(blob:Blob)=>{
      if(!media.isConnected)return;
      const preview=el('img','installed-local-cockpit');
      preview.alt=tr('3D cockpit preview');
      preview.title=preview.alt;
      preview.decoding='async';
      const url=URL.createObjectURL(blob);
      preview.onload=()=>{
        URL.revokeObjectURL(url);
        if(!media.isConnected)return;
        media.dataset.thumbnail='true';
        media.dataset.localCockpit='true';
        showZoomable(preview,blob,()=>uploadedCockpitPreview(item.id));
      };
      preview.onerror=()=>URL.revokeObjectURL(url);
      preview.src=url;
    };
    void cockpitPreview(item.id).catch(()=>undefined).then(blob=>{
      if(!media.isConnected)return;
      if(blob)showCockpitShot(blob);
      else if(desktop)queueCockpitSnapshot(media,{id:item.id,folder:item.id,slug:item.cockpitAircraft?.[0]},showCockpitShot);
    });
  }
}

function installedChangedAt(stamp?:number,now=Date.now()){
  if(!stamp||!Number.isFinite(stamp))return undefined;
  const date=new Date(stamp);
  if(!Number.isFinite(date.getTime()))return undefined;
  const elapsed=Math.max(0,now-stamp);
  const relative=new Intl.RelativeTimeFormat(language,{numeric:'auto'});
  const [unit,length]=elapsed>=31_536_000_000?['year',31_536_000_000] as const:
    elapsed>=2_592_000_000?['month',2_592_000_000] as const:
    elapsed>=86_400_000?['day',86_400_000] as const:
    elapsed>=3_600_000?['hour',3_600_000] as const:
    ['minute',60_000] as const;
  const changed=el('time','installed-changed');
  changed.dateTime=date.toISOString();
  changed.title=new Intl.DateTimeFormat(language,{dateStyle:'long',timeStyle:'short'}).format(date);
  changed.textContent=tr('Last changed:')+' '+relative.format(-Math.floor(elapsed/length),unit);
  return changed;
}

function renderInstalled(){
  if(view!=='installed')return;
  const list=q('installed-list');
  artworkObserver.disconnect();
  visibleInstalled=filterLibrary();
  retainVisible(installedSelection,visibleInstalled.filter(removable));
  q('installed-toolbar').hidden=!visibleInstalled.length;
  q('installed-filters').hidden=!installed.length;
  const total=installed.reduce((n,item)=>n+item.size,0);
  const count=visibleInstalled.length===installed.length?tr(installed.length+' '+(installed.length===1?'skin':'skins')):
    visibleInstalled.length+' / '+installed.length;
  text('installed-summary',count+' · '+fmt(total)+' '+tr('on disk'));
  list.replaceChildren();
  if(!installed.length){
    const empty=el('div','installed-empty');
    empty.append(el('p','',game.game?'No skins installed. Choose one from WT Live or import an unpacked skin folder.':'Choose your War Thunder folder in Settings.'));
    empty.append(btn(game.game?'Browse':'Settings',()=>showPage(game.game?'browse':'settings'),'primary'));
    list.append(empty);
  }else if(!visibleInstalled.length){
    const empty=el('div','installed-empty');
    empty.append(el('p','','No skins match these filters.'),btn('Clear filters',()=>{
      libraryQuery.value='';libraryKind.value='all';libraryChanged();libraryQuery.focus();
    }));
    list.append(empty);
  }
  for(const item of visibleInstalled){
    const row=el('article','installed-row');
    const check=el('input','installed-check');
    check.type='checkbox';
    check.value=item.id;
    check.setAttribute('aria-label',tr('Select')+' '+item.title);
    check.disabled=changingInstalled||!removable(item);
    check.onclick=event=>{
      selectRange(installedSelection,visibleInstalled.filter(removable).map(entry=>entry.id),
        event.shiftKey?selectionAnchor:undefined,item.id,check.checked);
      selectionAnchor=item.id;
      paintInstalledSelection();
    };
    const artwork=installedArtwork(item);
    const copy=el('div','installed-copy');
    copy.append(el('h2','installed-title',item.title));
    if(item.title!==item.id&&item.kind==='folder')copy.title=item.id;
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
    const metadata=copy.lastElementChild!;
    metadata.className='installed-size installed-metadata';
    const changed=installedChangedAt(item.changedAt);
    if(changed)metadata.append(changed);
    const actions=el('div','installed-actions');
    const post=item.post;
    const target=game.target;
    const busy=changingInstalled||switchingGame||!removable(item);
    const showFolder=()=>void openSkinFolder(item.id,target).catch(e=>error('Could not open skin folder.',e));
    const more=el('details','installed-menu');
    const trigger=el('summary','ghost installed-menu-trigger',tr('More'));
    trigger.setAttribute('aria-label',tr('More actions')+': '+item.title);
    const popup=el('div','installed-menu-popup');
    more.append(trigger,popup);
    const menuAction=(icon:string,label:string,action:()=>void,cls='ghost')=>{
      const control=iconButton(icon,label,()=>{
        more.open=false;
        trigger.focus();
        action();
      },cls);
      control.disabled=busy;
      popup.append(control);
    };
    more.ontoggle=()=>{
      if(!more.open)return;
      for(const other of list.querySelectorAll<HTMLDetailsElement>('.installed-menu[open]')){
        if(other!==more)other.open=false;
      }
    };
    more.onkeydown=event=>{
      if(event.key==='Escape'&&more.open){
        event.preventDefault();more.open=false;trigger.focus();
      }
    };
    more.addEventListener('focusout',event=>{
      if(event.relatedTarget instanceof Node&&!more.contains(event.relatedTarget))more.open=false;
    });
    const planes=item.vehicles.filter(v=>v.vehicle_type==='aircraft');
    if(desktop&&item.kind==='folder'&&planes.length){
      const preview=iconButton('cockpit-3d','3D preview',()=>{
        const current=()=>installed.find(entry=>entry.id===item.id);
        const control=()=>Array.from(q('installed-list').querySelectorAll<HTMLElement>('.installed-row')).find(row=>row.dataset.skinId===item.id)?.querySelector<HTMLButtonElement>('.cockpit-edit-action');
        void previewInstalled(item,planes,target,target==='live'?{edit:{
          label:'Edit cockpit',
          canRun:()=>view==='installed'&&game.target===target&&!switchingGame&&!changingInstalled&&!matchPaused&&!cockpitLaunchBusy&&!!current()&&removable(current()!)&&!!control()&&!control()!.disabled,
          run:choice=>{const b=control(),entry=current();if(b&&entry)void editInstalledCockpit(entry,b,choice.aircraft);}
        }}:{});
      },'ghost airframe-action');
      preview.disabled=busy;
      preview.onpointerenter=()=>warmAircraft(planes[0].slug,target);
      preview.onfocus=()=>warmAircraft(planes[0].slug,target);
      actions.append(preview);
    }
    if(game.target==='live'&&item.kind==='folder'&&(!item.vehicles.length||item.vehicles.some(v=>v.vehicle_type==='aircraft'))){
      const edit=iconButton('cockpit-edit','Edit cockpit',()=>void editInstalledCockpit(item,edit),'ghost cockpit-edit-action');
      edit.disabled=busy;
      actions.append(edit);
      menuAction('folder','Open skin folder',showFolder);
    }else if(item.kind==='folder'){
      const open=iconButton('folder','Open skin folder',showFolder);
      open.disabled=busy;
      actions.append(open);
    }else if(post){
      const source=iconButton('external','Open WT Live post',()=>void openPost(post));
      source.disabled=busy;
      actions.append(source);
    }
    if(post&&item.kind==='folder')menuAction('external','Open WT Live post',()=>void openPost(post));
    menuAction('delete','Remove skin',()=>void removeInstalled([item.id]),'ghost btn-delete');
    actions.append(more);
    row.dataset.skinId=item.id;
    row.append(check,artwork,copy,actions);
    list.append(row);
  }
  paintInstalledSelection();
}

async function refreshInstalled(){
  if(desktop&&(!desktopReady||matchPaused)){deferredInstalled=true;return;}
  if(!desktop){renderInstalled();return;}
  const generation=++installedLoading;
  try{
    const result=await api<{items:Installed[];manifest:Record<string,string[]>}>('installed',{target:game.target});
    if(generation!==installedLoading)return;
    installed=result.items.map(item=>({...item,vehicles:item.vehicles??[]}));
    installedMap=result.manifest;
    text('badge',String(installed.length));
    renderInstalled();
    if(posts.length)drawFeed();
    if(view==='favorites')renderFavorites();
  }catch(e){if(generation===installedLoading)error('Could not list installed skins',e);}
}

async function removeInstalled(ids:string[]){
  if(switchingGame||changingInstalled||!ids.length)return;
  const confirm=q<HTMLDialogElement>('remove-all-dialog');
  if(confirm.open)return;
  const target=game.target,root=game.skins;
  const removing=new Set(ids);
  const selection=installed.filter(item=>removing.has(item.id));
  if(selection.length!==ids.length||selection.some(item=>!removable(item)))return;
  text('remove-all-title',ids.length===1?'Remove skin?':'Remove selected skins?');
  text('remove-all-message','These files will be permanently deleted.');
  text('removal-count',tr(selection.length+' '+(selection.length===1?'skin':'skins'))+' · '+tr(targetName(target)));
  text('removal-size',fmt(selection.reduce((n,item)=>n+item.size,0)));
  q('removal-items').replaceChildren(...selection.map(item=>{
    const row=el('li');
    const info=el('div');
    info.append(el('strong','',item.title));
    if(item.id!==item.title)info.append(el('small','',item.id));
    row.append(glyph(item.kind==='folder'?'folder':'file'),info,el('span','',fmt(item.size)));
    return row;
  }));
  text('removal-action',ids.length===1?'Remove skin':'Remove selected');
  confirm.returnValue='cancel';
  const decision=new Promise<string>(resolve=>confirm.addEventListener('close',()=>resolve(confirm.returnValue),{once:true}));
  confirm.showModal();q('removal-items').scrollTop=0;
  if(await decision!=='remove')return;
  const latest=new Map(installed.map(item=>[item.id,item]));
  if(switchingGame||changingInstalled||target!==game.target||root!==game.skins||
    selection.some(item=>{
      const now=latest.get(item.id);
      return !now||!removable(now)||now.changedAt!==item.changedAt||now.size!==item.size;
    })){
    error('Could not remove skins','The selection changed. Rescan and try again.');return;
  }
  changingInstalled=true;
  const rows=[...q('installed-list').querySelectorAll<HTMLElement>('.installed-row')]
    .filter(row=>removing.has(row.dataset.skinId??''));
  const affected=new Set(selection.filter(item=>item.post).map(item=>item.post!));
  affected.forEach(post=>pendingDeletes.add(post));
  paintInstalledSelection();
  q('installed-list').querySelectorAll<HTMLInputElement|HTMLButtonElement>('input,button')
    .forEach(control=>{control.disabled=true;});
  rows.forEach(row=>row.classList.add('is-removing'));
  try{
    await api<number>('delete_skins',{ids,target:game.target});
    if(game.target==='live')void forgetCockpitPreviews(ids).catch(()=>{});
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
  const ids=[...new Set(installedMap[p.post_url]??[])];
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
  const selected=visibleInstalled.filter(item=>removable(item)&&installedSelection.has(item.id));
  if(!selected.some(item=>item.kind==='folder'))return;
  const ids=selected.map(item=>item.id);
  lockGameControls(true);
  text('installed-copy-result',source==='live'?'Copying from Live to Dev.':'Copying from Dev to Live.');
  try{
    const report=await api<CopyReport>('copy_selected_skins',{source,ids});
    if(report.failed)void playSound('error');else if(report.copied)void playSound('done');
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
    if(report.failed)void playSound('error');else if(report.copied)void playSound('done');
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
  const t=toast('Importing skin',tr(targetName(target)),false,0); t.append(el('progress'));void playSound('start');
  try{
    const result=await api<InstallResult>('import',{paths,folders_only:true,target,details:true}); const names=result.names;t.remove();if(names.length)void playSound('done');toast('Skin installed',tr(targetName(target))+' · '+names.join(', ')+mirrorSummary(result.mirror));reportMirror(result.mirror);
    log('Imported '+names.length+' skin'+(names.length===1?'':'s'));await refreshInstalled();
  }catch(e){t.remove();void playSound('error');error('Import failed',e);}
}
async function chooseImport(){
  try{
    const pick=await open({directory:true,multiple:false,title:tr('Choose the unpacked skin folder')});
    if(pick)await importPaths(Array.isArray(pick)?pick:[pick]);
  }catch(e){error('Could not choose folder',e);}
}
async function installOnline(p:Post,target:InstallTarget=game.target,cockpitStage=false):Promise<InstallResult|undefined>{
  if(switchingGame||downloading.has(p.post_url)||pendingDeletes.has(p.post_url)||!p.download_url)return;
  if(target===game.target&&!game.game||game.available?.[target]===false){error('Game folder required','Choose the War Thunder installation first.'); showPage('settings');return;}
  if(target===game.target&&game.userskinsError){error('UserSkins unavailable',game.userskinsError);showPage('settings');return;}
  const requestId=id(); downloading.set(p.post_url,requestId);
  const detail=q<HTMLDialogElement>('details');
  if(detail.open&&detail.dataset.post===p.post_url){
    for(const button of detail.querySelectorAll<HTMLButtonElement>('.download-action,.cockpit-edit-action'))button.disabled=true;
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
    if(e.stage==='Installing'||e.stage==='Preparing cockpit')cancel.disabled=true;
  };
  if(view==='browse')drawFeed();else if(view==='favorites')renderFavorites();
  try{
    const result=await api<InstallResult>('download',{url:p.download_url,post:p.post_url,title:p.title,fileName:p.file_name,thumbnail:p.thumbnail_url,vehicle:p.vehicle_slug??'',target,details:true,cockpit_stage:cockpitStage},requestId,onEvent); const paths=result.names;
    if(cockpitStage){t.remove();return result;}
    t.remove();if(paths.length)void playSound('done');toast('Installed',tr(targetName(target))+' · '+paths.join(', ')+mirrorSummary(result.mirror));reportMirror(result.mirror);log('Installed '+p.title+' · '+tr(targetName(target)));await refreshInstalled();
    return result;
  }catch(e){t.remove();if(/cancelled/i.test(escapeError(e)))toast('Download cancelled','No skin was installed.');else{void playSound('error');error('Download or install failed',e);}}
  finally{
    downloading.delete(p.post_url);updateTransfer(p.post_url);
    if(view==='installed')renderInstalled();
    if(posts.length)drawFeed();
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
const folderToggle=q<HTMLInputElement>('open-saved-skin');
folderToggle.checked=opensSavedSkinFolders();
folderToggle.onchange=()=>setOpensSavedSkinFolders(folderToggle.checked);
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
  button.onclick=()=>void playSound(button.dataset.previewSound as Sound,true);
});
q('open-hangar').onclick=()=>void invoke('open_hangar_page').catch(e=>error('Could not open localhost:8111',e));
q('recheck-hangar').onclick=async()=>{
  const button=q<HTMLButtonElement>('recheck-hangar');
  button.disabled=true;
  try{
    while(polling)await new Promise(resolve=>setTimeout(resolve,100));
    if(vehicleMode!=='auto'||vehicle||matchPaused)return;
    await poll(true);
    if(!vehicle&&hangar.online&&!hangar.slug){
      text('hangar-advice','No vehicle ID was found. If localhost:8111 also shows no vehicle, restart War Thunder and return to the hangar.');
    }
  }finally{button.disabled=false;}
};
q('pick-vehicle').onclick=()=>void pickVehicle();
q('auto').onclick=()=>{activateVehicle(undefined,'auto');void poll(true);};
q('all').onclick=()=>activateVehicle(undefined,'all');
q('more').onclick=()=>{resetFeedAuto();void getFeed(true);};
skinStylePicker.onchange=()=>{
  const next=skinStylePicker.value as Style;
  if(!styles.includes(next))return;
  skinStyle=next;
  persistence('skinStyle',skinStyle);
  paintStyleControl();
  redrawFeedFilter();
};
q('pbr').onclick=()=>{pbr=!pbr;q('pbr').setAttribute('aria-pressed',String(pbr));redrawFeedFilter();};
q('installed-refresh').onclick=()=>{installedPreviews.clear();void refreshInstalled();};
q<HTMLInputElement>('installed-all').onchange=event=>{
  const checked=(event.currentTarget as HTMLInputElement).checked;
  installedSelection.clear();
  selectionAnchor=undefined;
  if(checked)for(const item of visibleInstalled.filter(removable))installedSelection.add(item.id);
  paintInstalledSelection();
};
q('installed-remove').onclick=()=>void removeInstalled(visibleInstalled
  .filter(item=>removable(item)&&installedSelection.has(item.id)).map(item=>item.id));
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
function drawCockpitButton(){
  q('cockpit-editor').hidden=!desktop || vehicle?.vehicle_type!=='aircraft';
  const button=q<HTMLButtonElement>('cockpit-template');
  button.hidden=vehicle?.vehicle_type!=='aircraft';
  button.disabled=exportingCockpit;
  button.setAttribute('aria-busy',String(exportingCockpit));
  text('cockpit-template-label',exportingCockpit?'Exporting cockpit…':'Cockpit template');
}
q('cockpit-editor').onclick=()=>{
  const selected=vehicle;
  if(!desktop||selected?.vehicle_type!=='aircraft')return;
  void import('./cockpit-editor').then(m=>m.showCockpitEditor(selected.slug,displayVehicleName(selected.name??selected.slug),undefined,detail=>log(detail,false)))
    .catch(e=>error('Could not open cockpit editor',e));
};
q('cockpit-template').onclick=async()=>{
  const selected=vehicle;
  if(!desktop||exportingCockpit||selected?.vehicle_type!=='aircraft')return;
  const target=game.target;
  exportingCockpit=true;drawCockpitButton();void playSound('start');
  try{
    const template=await invoke<{name:string;texture:string;width:number;height:number}>('create_cockpit_template',{id:id(),slug:selected.slug,target});
    void playSound('done');
    const notice=toast('Cockpit template created',template.name+' · '+template.width+' × '+template.height+' DDS');
    notice.append(iconButton('folder','Open skin folder',()=>void openSkinFolder(template.name,target).catch(e=>error('Skin saved, but the folder could not be opened.',e))));
    void openSkinFolderIfEnabled(template.name,target).catch(e=>log('Could not show cockpit template: '+escapeError(e),false));
    log('Created cockpit template: '+template.name);
    void refreshInstalled();
  }catch(e){void playSound('error');error('Could not export cockpit',e);}
  finally{exportingCockpit=false;drawCockpitButton();}
};
q('pin-vehicle').onclick=()=>{if(vehicle)toggleVehiclePin(vehicle);};
drawVehicle();
q('import-dir').onclick=()=>void chooseImport();
const imageViewer=q<HTMLDialogElement>('image-viewer');
q('image-viewer-close').onclick=()=>imageViewer.close();
imageViewer.addEventListener('close',()=>{
  if(imageViewer.open)return;
  q<HTMLImageElement>('image-viewer-art').removeAttribute('src');
  if(ownedViewerUrl)URL.revokeObjectURL(ownedViewerUrl);
  ownedViewerUrl=undefined;
  imageViewer.querySelector('.image-viewer-cockpit-inset')?.remove();
  if(ownedViewerInsetUrl)URL.revokeObjectURL(ownedViewerInsetUrl);
  ownedViewerInsetUrl=undefined;
});
useBackdropDismiss(imageViewer);
imageViewer.addEventListener('close',()=>{
  if(imageViewer.open)return;
  viewerGallery=undefined;
  const art=q<HTMLImageElement>('image-viewer-art');
  art.onerror=null;art.hidden=false;
  q('viewer-pagination').hidden=q('viewer-error').hidden=true;
});
q('viewer-prev').onclick=()=>changeViewerImage(-1);
q('viewer-next').onclick=()=>changeViewerImage(1);
document.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||
    event.target instanceof HTMLElement&&event.target.matches('input,textarea,select,[contenteditable=true]'))return;
  const modal=document.querySelector('dialog:modal');
  if(event.key==='Escape'&&!modal&&view==='browse'&&comparing){setComparing(false);return;}
  if(view==='browse'&&skinDetails.open&&!imageViewer.open&&(!modal||modal===skinDetails)&&['j','k'].includes(event.key.toLowerCase())){
    stepPost(event.key.toLowerCase()==='j'?1:-1);
    event.preventDefault();
    return;
  }
  const dir=event.key==='ArrowRight'?1:event.key==='ArrowLeft'?-1:0;
  if(!dir)return;
  if(imageViewer.open&&viewerGallery)changeViewerImage(dir);
  else if(skinDetails.open&&detailGallery&&(!modal||modal===skinDetails))detailGallery.select(detailGallery.index+dir);
  else return;
  event.preventDefault();
});
setupImageViewer(imageViewer,q('image-viewer-stage'),q<HTMLImageElement>('image-viewer-art'),
  q<HTMLButtonElement>('image-viewer-rotate'),q<HTMLButtonElement>('image-viewer-reset'));
useBackdropDismiss(q<HTMLDialogElement>('details'));
const skinDetails=q<HTMLDialogElement>('details');
skinDetails.addEventListener('close',()=>{
  if(skinDetails.open)return;
  detailGallery=undefined;
  q('detail-content').replaceChildren();
  for(const button of q('grid').querySelectorAll<HTMLButtonElement>('.card-title[aria-current]'))button.removeAttribute('aria-current');
  restoreBrowseDialogReturn();
});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||!skinDetails.open||skinDetails.matches(':modal')||document.querySelector('dialog:modal'))return;
  event.preventDefault();
  skinDetails.close();
});
window.matchMedia('(min-width: 1040px)').addEventListener('change',()=>{
  if(skinDetails.open&&view==='browse')skinDetails.close();
});
q('diagnose').onclick=async()=>{text('diagnostic-output','Running checks…');try{text('diagnostic-output',JSON.stringify(await api('diagnostics'),null,2));}catch(e){text('diagnostic-output',escapeError(e));}};
q('refresh-catalog').onclick=async()=>{try{const list=await loadCatalog(true);log('Updated vehicle catalog · '+list.length+' vehicles');toast('Catalog refreshed',list.length+' vehicles available');}catch(e){error('Could not refresh catalog',e);}};
function layout(rows:boolean){
  q('grid').classList.toggle('rows',rows);
  q('grid-mode').classList.toggle('active',!rows);
  q('grid-mode').setAttribute('aria-pressed',String(!rows));
  q('list-mode').classList.toggle('active',rows);
  q('list-mode').setAttribute('aria-pressed',String(rows));
  persistence('rows',rows);
  queueFeedAuto();
}
layout(readLocal('rows',false));
q('grid-mode').onclick=()=>layout(false);q('list-mode').onclick=()=>layout(true);
let debounce=0;
q('clear-filters').onclick=()=>{
  const changed=Boolean(feedRequest.query);
  query.value='';
  window.clearTimeout(debounce);
  skinStylePicker.value=skinStyle='all';
  persistence('skinStyle',skinStyle);
  paintStyleControl();
  pbr=false;
  q('pbr').setAttribute('aria-pressed','false');
  if(changed)void refreshFeed();else redrawFeedFilter();
  query.focus();
};
updateFilterReset();
query.oninput=()=>{updateFilterReset();window.clearTimeout(debounce);debounce=window.setTimeout(()=>void refreshFeed(),300);};
sort.onchange=()=>{persistence('sort',sort.value);void refreshFeed();};
document.addEventListener('keydown',e=>{
  if(!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='k'||document.querySelector('dialog:modal'))return;
  e.preventDefault();
  const field=view==='installed'&&installed.length?libraryQuery:view==='favorites'&&favorites.size?favoriteQuery:query;
  if(field===query&&view!=='browse')showPage('browse');
  field.focus();field.select();
});
const feedScroll=document.querySelector('main');
function fitInspector(){
  if(!skinDetails.open||skinDetails.matches(':modal')||!feedScroll)return;
  const bottom=feedScroll.getBoundingClientRect().bottom;
  const top=skinDetails.getBoundingClientRect().top;
  skinDetails.style.setProperty('--inspector-room',Math.max(300,Math.floor(bottom-top-14))+'px');
}
feedScroll?.addEventListener('scroll',fitInspector,{passive:true});
window.addEventListener('resize',fitInspector);
new ResizeObserver(fitInspector).observe(q('browse').querySelector('.hero')!);
feedScroll?.addEventListener('scroll',queueFeedAuto,{passive:true});
feedScroll?.addEventListener('wheel',e=>{if(e.deltaY>0)resumeFeedAuto();},{passive:true});
window.addEventListener('resize',queueFeedAuto);
document.addEventListener('keydown',e=>{
  if(e.target instanceof HTMLElement&&(e.target.matches('input,textarea,select')||e.target.isContentEditable))return;
  if(['PageDown','ArrowDown','End',' '].includes(e.key))resumeFeedAuto();
});
const onboarding=installOnboarding({navigate:showPage,translate:tr});
qs('[data-replay-tutorial]').forEach(button=>button.onclick=()=>onboarding.replay());
text('about-version','Version '+studioVersion);
const newYear=setupNewYear();
const checkReleaseNotes=setupReleaseNotes({
  install:async tag=>{
    if(downloading.size||pendingDeletes.size||changingInstalled||switchingGame||cockpitLaunchBusy||exportingCockpit){
      throw Error('busy');
    }
    await invoke<void>('install_studio_update',{tag});
  },
  version:studioVersion,desktop,translate:tr,
  open:(page,tag)=>invoke<void>('open_project_page',{page,tag:tag??null}),
});
const matchDialog=q<HTMLDialogElement>('match-mode');
const matchIgnore=q<HTMLButtonElement>('match-ignore');
const matchSetting=q<HTMLInputElement>('match-mode-enabled');
matchModeEnabled=readLocal('pause-during-match',true);
matchSetting.checked=matchModeEnabled;
matchSetting.onchange=()=>{
  matchModeEnabled=matchSetting.checked;
  persistence('pause-during-match',matchModeEnabled);
  matchGuard=createMatchGuard();
  if(!matchModeEnabled&&matchPaused){
    resumeFromIgnore=true;
    setMatchPaused(false);
    resumeDesktopWork();
  }
  void poll();
};
function setMatchPaused(paused:boolean){
  if(matchPaused===paused)return;
  matchPaused=paused;
  document.documentElement.toggleAttribute('data-match-paused',paused);
  window.dispatchEvent(new Event('studio-match-mode'));
  if(paused){
    generation++;
    installedLoading++;
    deferredInstalled=true;
    feedLoading=false;
    resetFeedAuto();
    matchDialog.showModal();
  }else if(matchDialog.open)matchDialog.close();
}
function resumeDesktopWork(){
  if(!desktopReady||matchPaused)return;
  if(!desktopExtrasStarted){
    desktopExtrasStarted=true;
    void loadVehicleSymbols();
    checkReleaseNotes();
    if(!newYear.maybeShow(()=>onboarding.maybeStart()))onboarding.maybeStart();
    if(!vehicle&&vehicleMode==='auto'&&!feedLoading)void refreshFeed();
  }
  if(deferredInstalled){deferredInstalled=false;void refreshInstalled();}
  queueFeedAuto();
}
matchDialog.addEventListener('cancel',event=>event.preventDefault());
matchIgnore.onclick=()=>{
  matchGuard.ignore();
  resumeFromIgnore=true;
  setMatchPaused(false);
  void poll();
  resumeDesktopWork();
};
if(desktop){
  setupWindowControls();
  void getCurrentWebview().onDragDropEvent(e=>{
    const p=e.payload;
    if(matchPaused)return;
    q('drop').classList.toggle('drag',p.type==='enter'||p.type==='over');
    if(p.type==='drop')void importPaths(p.paths);
  }).catch(e=>error('Drag and drop unavailable',e));
  lockGameControls(true);
  void api<Settings>('settings').then(applySettings).then(refreshInstalled).catch(e=>error('Could not start backend',e)).finally(()=>lockGameControls(false));
  void poll().then(()=>{desktopReady=true;resumeDesktopWork();});
  window.setInterval(()=>void poll(),matchPollInterval);
}else{
  text('rail-status','Design preview');
  log('Design preview · backend available in the Windows app');
}
if(!desktop)void refreshFeed();
