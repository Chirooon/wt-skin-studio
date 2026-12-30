const repository='https://github.com/Chirooon/wt-skin-studio';
const endpoint='https://api.github.com/repos/Chirooon/wt-skin-studio/releases?per_page=30';
const cacheKey='studio-releases-v1';
const seenKey='studio-release-seen';
const lifetime=6*60*60*1000;

type Note={tag:string,title:string,lines:string[],highlight?:string,date?:string};
type ReleaseCache={time:number,notes:Note[]};
type Destination='project'|'releases'|'version';
type Options={version:string,desktop:boolean,install:(tag:string)=>Promise<void>,open:(page:Destination,tag?:string)=>Promise<void>,translate:(line:string)=>string};
const known:Note[]=[
  {tag:'v4.0.10',date:'2026-12-11',title:'Skins on Live and Dev',lines:['Pick which game gets new skins. Live is still the default.','Copy selected skins between Live and Dev without replacing your existing copies.','New folders use the skin title instead of a generic vehicle name.']},
  {tag:'v4.0.9',date:'2026-12-06',title:'Simpler skin removal',lines:['Removing a skin frees the space right away. There is no Undo.','Removing everything still asks you to confirm first.']},
  {tag:'v4.0.6',date:'2026-12-06',title:'A better gallery and vehicle picker',lines:['Skin previews are bigger, and you can switch the app between English and Russian.','Find vehicles using flags, class icons and Realistic Battles ratings.']},
  {tag:'v4.0.5',date:'2026-12-04',title:'Find and pin your vehicles',lines:['Pin the vehicles you use most. Recent choices are easy to find again.','The picker only loads previews when you search.']},
];
export const since4010:Note[]=[
  {tag:'v4.5.0',date:'2026-12-30',title:'TarmacWT — Final release',lines:[
    'WT Skin Studio is now TarmacWT, with a new layered-skin icon, charcoal and ivory styling and a custom Windows installer.',
    'The title bar offers verified updates from GitHub.',
    'Added a New Year’s Easter egg.',
    'Open 3D preview in Browse or Installed to inspect a skin on a supported aircraft. Rotate the model or jump to the underside view.',
    'Upload up to four cockpit photos, one at a time. Use the × beside any filename to remove just that photo, even before placing it.',
    'Compare two WT Live galleries side by side. Filter installed skins by vehicle or source and sort by size.',
    'This is my last release of WT Skin Studio. Thank you to everyone who shared a skin, reported a bug or took the time to try it.'
  ]},
  {tag:'v4.4.3',date:'2026-12-23',title:'Full aircraft previews',lines:[
    'Preview exterior paint on the aircraft. Rotate, zoom, download the skin or edit the cockpit from the viewer.',
    'Recent previews reopen faster, with smoother loading feedback. Incomplete packs can still be imported; missing exterior paint uses stock textures where available.',
    'Remove entire selected skin folders, even if they were installed manually or lack texture files. Missing preview textures are highlighted. If the hangar is connected but empty, open localhost:8111 or check again.',
    'New download, success and error sounds. Try them in Settings.'
  ]},
  {tag:'v4.3.0',date:'2026-12-23',title:'Browse and compare',lines:['Compare two galleries side by side and filter installed skins by vehicle, source or size.']},
  {tag:"v4.2.1",date:"2026-12-21",title:"Downloads and image previews",lines:["Skin downloads no longer fail on broken characters in a post title.", "Temporary download failures are retried. Invalid or unavailable downloads show a clearer message.", "Open a preview to zoom with the mouse wheel or rotate it 90 degrees."]},
  {tag:'v4.2.0',date:'2026-12-19',title:"More photos, faster cockpits",lines:["Add several photos to one cockpit and adjust each one separately. Enlarge a cockpit screenshot in Installed to see the uploaded photo in the corner.", "In Installed, reopen a cockpit to edit your saved photos, add more, or start over. Saving updates the same skin and keeps its exterior.", "Small photos get a crisper export without increasing texture size. For older, baked-in photos, choose Start new or Add more photos. Edit existing only appears when there are saved photo layers.", "Edit cockpit from Browse installs only the finished skin. Large 3D cockpits load faster without reducing texture quality. Browse includes the Spectre 35 vehicles."]},
  {tag:'v4.1.8',date:'2026-12-16',title:'Better cockpit previews and match settings',lines:["Installed and Merge show screenshots of the actual 3D cockpit where available. In Installed, click any preview to see it larger.","When more than one file fits, the picker points out the first choice as a starting point. Aircraft names in the editor use the same symbols as the vehicle list.","Cockpit photos retain more detail and support print, postcard, 35 mm film and anodized metal frames. Scratches and wear now affect the frame too.","More aircraft have editable stock cockpits, including older bombers. Saving a cockpit photo with an existing exterior no longer fails on a false texture conflict.","Studio checks for vehicle changes every second. The optional match pause reduces background work while you play; vehicle detection stays on.","Large universal tank packs can install just the textures needed for the selected vehicle.","Release notes show a date without a time and group small changes together."]},
  {
    "tag": "v4.1.0",
    "date": "2026-12-14",
    "title": "3D cockpit editor",
    "lines": [
      "Use the real cockpit model to place a photo on a panel, then adjust its size, angle, color and opacity before saving. Create a stock cockpit template when you want to edit the texture separately.",
      "Choose Edit cockpit from an opened Browse post or an Installed skin. Or use Merge to pair a cockpit with an exterior for the same aircraft.",
      "Browse shows the selected skin in a side panel. Show only historical or anime skins, hide anime, or put historical skins first. More matches load as you scroll.",
      "Installed shows recently changed skins first. Merge has preview images and can separate self-made cockpit skins from downloaded ones.",
      "The new layout includes an aircraft preview, a welcome tour you can replay from Settings, release notes, and an option to open Explorer after saving or merging."
    ]
  }
];
const tagPattern=/^v\d{1,5}\.\d{1,5}\.\d{1,5}$/;
function compare(a:string,b:string){
  const aa=a.replace(/^v/,'').split('.').map(Number),bb=b.replace(/^v/,'').split('.').map(Number);
  for(let i=0;i<3;i++){const order=aa[i]-bb[i];if(order)return order;}
  return 0;
}
export function releaseDay(value:unknown){
  if(typeof value!=='string')return undefined;
  const day=value.slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return undefined;
  const date=new Date(day+'T00:00:00Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===day?day:undefined;
}
export function displayReleaseDay(day:string,language:string){
  return new Intl.DateTimeFormat(language,{dateStyle:'medium',timeZone:'UTC'}).format(new Date(day+'T00:00:00Z'));
}
function cleanLine(value:string){
  return value.replace(/!\[[^\]]*\]\([^)]*\)/g,'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/<[^>]*>/g,'').replace(/[*`#_]+/g,'').trim().slice(0,200);
}
export function normalizeReleaseNotes(input:unknown):Note[]{
  if(!Array.isArray(input))return [];
  const found=new Map<string,Note>();
  for(const item of input.slice(0,40)){
    if(!item||typeof item!=='object'||item.draft||item.prerelease||typeof item.tag_name!=='string'||!tagPattern.test(item.tag_name)||found.has(item.tag_name))continue;
    const tag=item.tag_name as string;
    const title=typeof item.name==='string'?cleanLine(item.name).slice(0,80):'';
    const body:string[]=typeof item.body==='string'?item.body.slice(0,16000).split(/\r?\n/):[];
    const lines=body.filter(line=>/^\s*[-*]\s+/.test(line)).map(line=>cleanLine(line.replace(/^\s*[-*]\s+/,''))).filter(Boolean).slice(0,4);
    const featured=body.find(line=>/^\s*#{2,3}\s+highlight\s*:\s*\S/i.test(line));
    const highlight=featured?cleanLine(featured.replace(/^\s*#{2,3}\s+highlight\s*:\s*/i,'')).slice(0,90):'';
    const date=releaseDay(item.published_at);
    found.set(tag,{tag,title:title||tag,lines,...(highlight?{highlight}:{}),...(date?{date}:{})});
  }
  return [...found.values()].sort((a,b)=>compare(b.tag,a.tag));
}
function read<T>(key:string,fallback:T):T{
  try{return (JSON.parse(localStorage.getItem(key)??'null')??fallback) as T;}catch{return fallback;}
}
function write(key:string,value:unknown){try{localStorage.setItem(key,JSON.stringify(value));}catch{}}
function eligibleCache(value:unknown):value is ReleaseCache{
  if(!value||typeof value!=='object')return false;
  const {time,notes}=value as ReleaseCache;
  return Number.isFinite(time)&&Array.isArray(notes)&&notes.length<=40&&notes.every(n=>n&&tagPattern.test(n.tag)&&typeof n.title==='string'&&Array.isArray(n.lines)&&n.lines.every(l=>typeof l==='string')&&(n.highlight===undefined||typeof n.highlight==='string')&&(n.date===undefined||releaseDay(n.date)===n.date));
}
export function setupReleaseNotes(options:Options){
  const byId=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
  const button=byId<HTMLButtonElement>('release-notes-button'), dialog=byId<HTMLDialogElement>('release-notes-dialog');
  const list=byId('release-notes-list'), dot=byId('release-notes-dot'), state=byId('release-notes-state');
  const checkButton=byId<HTMLButtonElement>('release-notes-check');
  const notice=byId<HTMLButtonElement>('update-notice');
  const panel=byId('update-panel'), label=byId('update-version'), message=byId('update-message');
  const install=byId<HTMLButtonElement>('update-install');
  const close=byId<HTMLButtonElement>('release-notes-close');
  const tr=options.translate;
  let installing=false,updateError='';
  const initial=read<unknown>(cacheKey,null);
  let cache:ReleaseCache=eligibleCache(initial)?initial:{time:0,notes:[]};
  const available=()=>cache.notes.find(note=>compare(note.tag,options.version)>0);
  let checked=Boolean(cache.time),checking=false,failed=false,contentSignature='';
  const node=<K extends keyof HTMLElementTagNameMap>(tag:K,cls:string,value='')=>{
    const n=document.createElement(tag);n.className=cls;n.textContent=value;return n;
  };
  const safeOpen=(page:Destination,tag?:string)=>options.desktop
    ?options.open(page,tag)
    :Promise.resolve(window.open(repository+(page==='version'&&tag?'/releases/tag/'+tag:page==='releases'?'/releases':''),'_blank','noopener,noreferrer')).then(()=>{});
  function openLink(page:Destination,tag?:string){
    void safeOpen(page,tag).catch(()=>{state.textContent=tr('Could not open GitHub.');});
  }
  byId('about-project-link').onclick=e=>{e.preventDefault();openLink('project');};
  byId('release-notes-github').onclick=e=>{e.preventDefault();openLink('releases');};
  function render(){
    const notes=new Map(cache.notes.map(note=>[note.tag,note]));
    for(const note of [...known,...since4010.filter(n=>compare(n.tag,options.version)<=0)]){
      const date=notes.get(note.tag)?.date??note.date;
      notes.set(note.tag,{...note,date});
    }
    const entries=[...notes.values()].sort((a,b)=>compare(b.tag,a.tag));
    const newest=available();
    notice.hidden=panel.hidden=!options.desktop||!newest;
    if(newest){
      notice.textContent=tr('Update available')+' · '+newest.tag;
      label.textContent=tr('New version')+' '+newest.tag+'  ·  '+tr('Installed version')+' '+options.version;
      message.textContent=tr(installing?'Downloading and verifying the installer…':updateError||
        'Save your work first. Studio will close after verification, replace this version and reopen.');
      install.textContent=tr(installing?'Downloading…':'Download and install');
      install.disabled=checking||installing;
    }
    close.disabled=installing;
    if(newest&&dialog.open)write(seenKey,newest.tag);
    const seen=read(seenKey,'');
    dot.hidden=!newest||seen===newest.tag;
    button.title=tr(dot.hidden?'Release notes':'A new version is available');
    checkButton.hidden=!options.desktop;
    checkButton.disabled=checking||installing;
    state.textContent=tr(checking?'Checking GitHub…':failed?'Could not check GitHub. Saved notes are still here.':newest?'A new version is available.':checked?'You have the latest release.':'');
    const published=new Set([...cache.notes.map(note=>note.tag),...known.map(note=>note.tag),'v4.1.0']);
    const signature=JSON.stringify([entries,[...published]]);
    if(signature===contentSignature)return;
    contentSignature=signature;
    const previous=list.querySelector('.release-history');
    const expanded=new Set(Array.from(dialog.open?previous?.querySelectorAll<HTMLDetailsElement>('details[open]')??[]:[]).map(el=>el.dataset.version));
    const previousSummary=document.activeElement?.closest<HTMLElement>('.release-entry-heading')?.parentElement?.dataset.version;
    const history=node('section','release-history');
    for(const [index,note] of entries.entries()){
      if(note.tag==='v4.0.10')history.append(node('h3','release-section-heading release-older',tr('Earlier releases')));
      const entry=node('details','release-entry');
      entry.dataset.version=note.tag;
      entry.open=expanded.has(note.tag)||((!previous||!dialog.open)&&index===0)||Boolean(newest?.tag===note.tag&&!previous?.querySelector('[data-version="'+note.tag+'"]'));
      const head=node('summary','release-entry-heading');
      const name=node('span','release-entry-title'+(note.tag==='v4.1.0'?' release-cockpit-title':''),tr(note.title));
      const version=node('span','release-version',note.tag.slice(1));
      const chevron=node('span','release-chevron');
      chevron.setAttribute('aria-hidden','true');
      head.append(version,name);
      if(note.date){
        const date=node('time','release-date',displayReleaseDay(note.date,document.documentElement.lang||'en'));
        date.dateTime=note.date;
        head.dataset.dated='true';
        head.append(date);
      }
      head.append(chevron);
      const body=node('div','release-entry-body');
      if(note.highlight)body.append(node('p','release-archive-highlight release-underline',tr(note.highlight)));
      if(note.lines.length){
        const bullets=node('ul','');
        for(const line of note.lines)bullets.append(node('li','',tr(line)));
        body.append(bullets);
      }else body.append(node('p','',tr('Read this release on GitHub for details.')));
      if(published.has(note.tag)){
        const link=node('a','release-link',tr('View release on GitHub'));
        link.href=repository+'/releases/tag/'+note.tag;
        link.onclick=e=>{e.preventDefault();openLink('version',note.tag);};
        body.append(link);
      }
      entry.append(head,body);history.append(entry);
    }
    list.replaceChildren(history);
    if(previousSummary)history.querySelector<HTMLElement>('[data-version="'+previousSummary+'"] summary')?.focus();
  }
  async function check(force=false){
    if(!options.desktop||installing||checking||(!force&&Date.now()-cache.time<lifetime))return;
    checking=true;failed=false;updateError='';render();
    try{
      const answer=await fetch(endpoint,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(6000)});
      if(!answer.ok)throw Error('Release lookup failed');
      const json:unknown=await answer.json();
      if(!Array.isArray(json))throw Error('Release list is invalid');
      cache={time:Date.now(),notes:normalizeReleaseNotes(json)};
      checked=true;
      write(cacheKey,cache);
    }catch{failed=true;}
    finally{checking=false;render();}
  }
  button.onclick=()=>{
    if(!dialog.open){dialog.showModal();render();}
    void check();
  };
  notice.onclick=()=>button.click();
  dialog.addEventListener('cancel',e=>{if(installing)e.preventDefault();});
  close.onclick=()=>dialog.close();
  install.onclick=async()=>{
    const note=available();
    if(!options.desktop||!note||installing||checking)return;
    installing=true;updateError='';render();
    try{await options.install(note.tag);}
    catch(error){
      installing=false;
      updateError=error instanceof Error&&error.message==='busy'?'Wait for your current task to finish, then try again.':
        'Update failed. Check your connection or download the installer from GitHub.';
      render();
    }
  };
  checkButton.onclick=()=>void check(true);
  render();
  if(options.desktop)window.setInterval(()=>{if(!document.hidden)void check();},lifetime);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void check();});
  return ()=>void check(true);
}