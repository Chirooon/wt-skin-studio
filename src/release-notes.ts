const repository='https://github.com/Chirooon/wt-skin-studio';
const endpoint='https://api.github.com/repos/Chirooon/wt-skin-studio/releases?per_page=30';
const cacheKey='studio-releases-v1';
const seenKey='studio-release-seen';
const lifetime=6*60*60*1000;

type Note={tag:string,title:string,lines:string[],highlight?:string};
type ReleaseCache={time:number,notes:Note[]};
type Destination='project'|'releases'|'version';
type Options={version:string,desktop:boolean,open:(page:Destination,tag?:string)=>Promise<void>,translate:(line:string)=>string};
const known:Note[]=[
  {tag:'v4.0.10',title:'Skins on Live and Dev',lines:['Pick which game gets new skins. Live is still the default.','Copy selected skins between Live and Dev without replacing your existing copies.','New folders use the skin title instead of a generic vehicle name.']},
  {tag:'v4.0.9',title:'Simpler skin removal',lines:['Removing a skin frees the space right away. There is no Undo.','Removing everything still asks you to confirm first.']},
  {tag:'v4.0.6',title:'A better gallery and vehicle picker',lines:['Skin previews are bigger, and you can switch the app between English and Russian.','Find vehicles using flags, class icons and Realistic Battles ratings.']},
  {tag:'v4.0.5',title:'Find and pin your vehicles',lines:['Pin the vehicles you use most. Recent choices are easy to find again.','The picker only loads previews when you search.']},
];
const thisBuild=[
  'Browse now shows the selected skin in a side panel.',
  'Filter for historical or anime skins. More results load as you scroll.',
  'Installed shows recently changed skins first.',
  'Replay the tutorial from Settings.',
];
const tagPattern=/^v\d{1,5}\.\d{1,5}\.\d{1,5}$/;
function compare(a:string,b:string){
  const aa=a.replace(/^v/,'').split('.').map(Number),bb=b.replace(/^v/,'').split('.').map(Number);
  for(let i=0;i<3;i++){const order=aa[i]-bb[i];if(order)return order;}
  return 0;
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
    found.set(tag,{tag,title:title||tag,lines,...(highlight?{highlight}:{})});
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
  return Number.isFinite(time)&&Array.isArray(notes)&&notes.length<=40&&notes.every(n=>n&&tagPattern.test(n.tag)&&typeof n.title==='string'&&Array.isArray(n.lines)&&n.lines.every(l=>typeof l==='string')&&(n.highlight===undefined||typeof n.highlight==='string'));
}
export function setupReleaseNotes(options:Options){
  const byId=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
  const button=byId<HTMLButtonElement>('release-notes-button'), dialog=byId<HTMLDialogElement>('release-notes-dialog');
  const list=byId('release-notes-list'), dot=byId('release-notes-dot'), state=byId('release-notes-state');
  const checkButton=byId<HTMLButtonElement>('release-notes-check');
  const tr=options.translate;
  const initial=read<unknown>(cacheKey,null);
  let cache:ReleaseCache=eligibleCache(initial)?initial:{time:0,notes:[]};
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
  function renderFeature(){
    const feature=node('section','release-feature');
    const heading=node('h3','release-feature-heading');
    heading.append(node('span','release-underline',tr('3D cockpit editor')));
    const text='You can now put a photo on a cockpit panel. To add one to a skin you already use, choose Edit cockpit in Installed.';
    feature.append(heading,node('p','release-feature-intro',tr(text)));
    return feature;
  }
  function renderOtherChanges(){
    const section=node('section','release-other');
    section.append(node('h3','release-section-heading',tr('Other changes')));
    const rows=node('ul','release-other-list');
    for(const line of thisBuild)rows.append(node('li','',tr(line)));
    section.append(rows);
    return section;
  }
  function render(){
    const notes=new Map(cache.notes.map(note=>[note.tag,note]));
    for(const note of known)notes.set(note.tag,note);
    const entries=[...notes.values()].sort((a,b)=>compare(b.tag,a.tag));
    const newest=entries.find(note=>compare(note.tag,options.version)>0);
    if(newest&&dialog.open)write(seenKey,newest.tag);
    const seen=read(seenKey,'');
    dot.hidden=!newest||seen===newest.tag;
    button.title=tr(dot.hidden?'Release notes':'A new version is available');
    checkButton.hidden=!options.desktop;
    checkButton.disabled=checking;
    state.textContent=tr(checking?'Checking GitHub…':failed?'Could not check GitHub. Saved notes are still here.':newest?'A new version is available.':checked?'You have the latest release.':'');
    const signature=JSON.stringify(entries);
    if(signature===contentSignature)return;
    contentSignature=signature;
    const previous=list.querySelector('.release-history');
    const expanded=new Set(Array.from(dialog.open?previous?.querySelectorAll<HTMLDetailsElement>('details[open]')??[]:[]).map(el=>el.dataset.version));
    const previousSummary=document.activeElement?.closest<HTMLElement>('.release-entry-heading')?.parentElement?.dataset.version;
    const history=node('section','release-history');
    history.append(node('h3','release-section-heading',tr('Release history')));
    for(const [index,note] of entries.entries()){
      const entry=node('details','release-entry');
      entry.dataset.version=note.tag;
      entry.open=expanded.has(note.tag)||((!previous||!dialog.open)&&index===0)||Boolean(newest?.tag===note.tag&&!previous?.querySelector('[data-version="'+note.tag+'"]'));
      const head=node('summary','release-entry-heading');
      const name=node('span','release-entry-title',tr(note.title));
      const version=node('span','release-version',note.tag.slice(1));
      const chevron=node('span','release-chevron');
      chevron.setAttribute('aria-hidden','true');
      head.append(version,name,chevron);
      const body=node('div','release-entry-body');
      if(note.highlight)body.append(node('p','release-archive-highlight release-underline',tr(note.highlight)));
      if(note.lines.length){
        const bullets=node('ul','');
        for(const line of note.lines)bullets.append(node('li','',tr(line)));
        body.append(bullets);
      }else body.append(node('p','',tr('Read this release on GitHub for details.')));
      const link=node('a','release-link',tr('View release on GitHub'));
      link.href=repository+'/releases/tag/'+note.tag;
      link.onclick=e=>{e.preventDefault();openLink('version',note.tag);};
      body.append(link);
      entry.append(head,body);history.append(entry);
    }
    list.replaceChildren(renderFeature(),renderOtherChanges(),history);
    if(previousSummary)history.querySelector<HTMLElement>('[data-version="'+previousSummary+'"] summary')?.focus();
  }
  async function check(force=false){
    if(!options.desktop||checking||(!force&&Date.now()-cache.time<lifetime))return;
    checking=true;failed=false;render();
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
  byId('release-notes-close').onclick=()=>dialog.close();
  checkButton.onclick=()=>void check(true);
  render();
  if(options.desktop)window.setTimeout(()=>void check(),1400);
}