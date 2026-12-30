import {invoke} from '@tauri-apps/api/core';
import {tr} from './i18n';
import {artUrl} from './vehicle-picker';
import {cockpitPreview,copyCockpitPreviews} from './cockpit-thumbnails';
import {queueCockpitSnapshot} from './cockpit-snapshot-queue';
import {playSound} from './sound';
import {openSkinFolder,openSkinFolderIfEnabled} from './skin-folder-preference';

type Skin = {id:string; name:string; aircraft:string; origin?:'studio'|'template'};
type Origin='studio'|'template'|'download'|'local';
const originLabel:Record<Origin,string>={studio:'Self-made',template:'Stock template',download:'Downloaded via TarmacWT',local:'Other local'};
type MergeOptions = {cockpits:Skin[]; exteriors:Skin[]};
type MergeResult = {name:string; aircraft:string};
type SkinMeta={id:string;title:string;thumbnail?:string;post?:string};
type Kind='cockpit'|'exterior';
const folder=(skin:Skin)=>skin.id.split('|',1)[0];
const normalize=(word:string)=>word.toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const sortText=(a:string,b:string)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'});

export function setupSkinMerge(onCreated:()=>void, aircraftTitle:(slug:string)=>string,
  loadMetadata:()=>Promise<SkinMeta[]>, loadPostThumbnail:(post:string)=>Promise<string>, onIssue?:(detail:string)=>void) {
  const get=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
  const form=get<HTMLFormElement>('merge-form'), submit=get<HTMLButtonElement>('merge-submit');
  const rescan=get<HTMLButtonElement>('merge-rescan'), open=get<HTMLButtonElement>('merge-open');
  const status=get('merge-status'), details=get<HTMLDetailsElement>('merge-error-details'), detailText=get('merge-error-text');
  const picked={cockpit:get('merge-selected-cockpit'),exterior:get('merge-selected-exterior')};
  const submitLabel=get('merge-submit-label');
  const controls=(side:Kind)=>({
    search:get<HTMLInputElement>('merge-'+side+'-search'),
    list:get('merge-'+side+'-list'), count:get('merge-'+side+'-count')
  });
  const panels={cockpit:controls('cockpit'),exterior:controls('exterior')};
  const roles:Kind[]=['cockpit','exterior'];
  let options:MergeOptions={cockpits:[],exteriors:[]};
  let meta=new Map<string,SkinMeta>(), previews=new Map<string,Promise<Blob|undefined>>();
  let selected:{cockpit:string;exterior:string}={cockpit:'',exterior:''};
  let scanning=false, merging=false, created=false, readFailed=false, lastCreated='', lastFolder='';
  const getPreview=(id:string)=>{
    let hit=previews.get(id);
    if(!hit){hit=cockpitPreview(id).catch(()=>undefined);previews.set(id,hit);}
    return hit;
  };
  const displayName=(skin:Skin)=>meta.get(folder(skin))?.title||skin.name;
  const aircraft=(skin:Skin)=>aircraftTitle(skin.aircraft);
  const primary=(skin:Skin)=>normalize(displayName(skin).replace(/\s*\(\d+\)$/u,''))===normalize(skin.aircraft)?aircraft(skin):displayName(skin);
  const currentCockpit=()=>options.cockpits.find(skin=>skin.id===selected.cockpit);
  const matches=(source?:Skin)=>source?options.exteriors.filter(skin=>skin.aircraft===source.aircraft && folder(skin)!==folder(source)):[];
  let onlyCompatible=false;
  const originPicker=get<HTMLSelectElement>('merge-cockpit-origin');
  const origin=(skin:Skin):Origin=>skin.origin??(meta.get(folder(skin))?.post?'download':'local');
  const allowsCockpit=(skin:Skin)=>(!onlyCompatible||matches(skin).length>0) &&
    (!originPicker.value||originPicker.value==='all'||originPicker.value===origin(skin));
  function updateCockpitFilters(){
    const source=currentCockpit();
    if(source&&!allowsCockpit(source)){
      selected={cockpit:'',exterior:''};created=false;message('');
      panels.exterior.search.value='';draw('exterior');
    }
    draw('cockpit');sync();
  }
  originPicker.onchange=updateCockpitFilters;
  get<HTMLInputElement>('merge-match-only').onchange=(e)=>{
    onlyCompatible=(e.currentTarget as HTMLInputElement).checked;
    updateCockpitFilters();
  };

  function node<K extends keyof HTMLElementTagNameMap>(tag:K, cls:string, text=''){
    const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;
  }
  function message(value:string, kind:'plain'|'error'|'ok'='plain', error?:unknown){
    status.hidden=!value;status.dataset.kind=kind;status.textContent=value;
    details.open=false;
    details.hidden=error===undefined;
    const detail=error instanceof Error?error.message:error===undefined?'':String(error);
    detailText.textContent=detail;
    if(detail)onIssue?.(detail);
  }
  function updateImage(media:HTMLElement, src:string|Blob, label:string) {
    if(!src)return;
    const image=node('img','merge-thumb-image');
    image.alt='';image.loading='lazy';image.decoding='async';
    const local=typeof src!=='string', url=typeof src==='string'?src:URL.createObjectURL(src);
    const release=()=>{if(local)URL.revokeObjectURL(url);};
    image.onload=()=>{
      if(media.firstElementChild!==image){release();return;}
      media.dataset.kind=label;
      media.querySelector('.merge-thumb-label')!.textContent=tr(label);
      release();
    };
    image.onerror=()=>{
      if(media.firstElementChild===image)image.remove();
      release();
    };
    image.src=url;
    media.prepend(image);
    const prev=media.children[1];
    if(prev instanceof HTMLImageElement){
      const show=image.onload;
      image.onload=e=>{show?.call(image,e);if(media.firstElementChild===image)prev.remove();};
    }
  }
  function photo(skin:Skin,side:Kind) {
    const media=node('span','merge-thumb');
    const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
    icon.setAttribute('class','icon');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');
    const use=document.createElementNS('http://www.w3.org/2000/svg','use');
    use.setAttribute('href',side==='cockpit'?'#icon-cockpit-template':'#icon-image');
    icon.append(use);
    media.append(icon,node('span','merge-thumb-label',''));
    const record=meta.get(folder(skin));
    if(side==='exterior'&&record?.thumbnail) {
      updateImage(media,record.thumbnail,'Skin preview');
    }else{
      const artwork=artUrl(skin.aircraft);
      if(artwork)updateImage(media,artwork,'Aircraft image');
      if(side==='cockpit')void getPreview(skin.id).then(blob=>{
        if(!media.isConnected)return;
        if(blob){updateImage(media,blob,'3D cockpit preview');return;}
        if(skin.origin!=='template')queueCockpitSnapshot(media,{id:skin.id,folder:folder(skin),slug:skin.aircraft},shot=>{
          previews.set(skin.id,Promise.resolve(shot));
          updateImage(media,shot,'3D cockpit preview');
        });
      });
      else if(record?.post && skin.id===selected.exterior)
        void loadPostThumbnail(record.post).then(src=>{if(src&&media.isConnected)updateImage(media,src,'Skin preview');});
    }
    return media;
  }
  function selectedTile(side:Kind,skin?:Skin){
    const target=picked[side];
    const label=tr(side==='cockpit'?'Cockpit skin':'Exterior skin');
    const key=JSON.stringify([skin?.id,skin&&primary(skin),skin&&meta.get(folder(skin))?.thumbnail,label]);
    if(target.dataset.key===key)return;
    target.dataset.key=key;
    target.classList.toggle('is-empty',!skin);
    const copy=node('span','merge-selected-copy');
    copy.append(node('span','merge-selected-label',label));
    if(!skin){
      target.replaceChildren(copy);
      return;
    }
    const name=primary(skin);
    const title=node('strong','',name);
    title.title=name;
    copy.append(title);
    target.replaceChildren(photo(skin,side),copy);
  }
  function select(side:Kind,skin:Skin){
    selected[side]=skin.id;
    if(side==='cockpit'){
      if(!matches(skin).some(item=>item.id===selected.exterior))selected.exterior='';
      panels.exterior.search.value='';
      draw('exterior');
    }
    created=false;message('');
    sync();
    const list=panels[side].list;
    for(const child of list.querySelectorAll<HTMLButtonElement>('button[data-id]')){
      child.setAttribute('aria-pressed',String(child.dataset.id===skin.id));
      if(child.dataset.id===skin.id&&side==='exterior'){
        const first=child.firstElementChild;
        const rec=meta.get(folder(skin));
        if(first instanceof HTMLElement&&!rec?.thumbnail&&rec?.post)
          void loadPostThumbnail(rec.post).then(src=>{if(src&&first.isConnected)updateImage(first,src,'Skin preview');});
      }
    }
  }
  function draw(side:Kind){
    const panel=panels[side], source=currentCockpit();
    const all=side==='cockpit'?options.cockpits.filter(allowsCockpit):matches(source);
    const words=normalize(panel.search.value).split(/\s+/).filter(Boolean);
    const items=all.filter(skin=>{
      const haystack=normalize([displayName(skin),skin.name,skin.aircraft,aircraft(skin)].join(' '));
      return words.every(word=>haystack.includes(word));
    });
    items.sort((a,b)=>(side==='cockpit'?Number(!!matches(b).length)-Number(!!matches(a).length):0)
      ||sortText(aircraft(a),aircraft(b))||sortText(displayName(a),displayName(b)));
    panel.count.textContent=scanning||readFailed?'':String(items.length);
    panel.list.replaceChildren();
    if(!items.length){
      const empty=scanning?(side==='cockpit'?'Reading Live UserSkins.':'Select a cockpit first'):
        readFailed?'':side==='exterior'&&!source?'Select a cockpit first':
        all.length?'No skins match your search.':side==='cockpit'?(options.cockpits.length?'No cockpit skins match these filters.':'No cockpit skins found'):'No matching exterior';
      if(empty)panel.list.append(node('p','merge-empty',tr(empty)));
      return;
    }
    for(const skin of items){
      const row=node('button','merge-skin');
      row.type='button';row.dataset.id=skin.id;
      row.disabled=merging||scanning;
      row.setAttribute('aria-pressed',String(selected[side]===skin.id));
      const copy=node('span','merge-skin-copy');
      const name=primary(skin), plane=aircraft(skin);
      copy.append(node('strong','',name));
      const details=[plane!==name?plane:'',skin.name!==name?skin.name:''].filter(Boolean).join(' · ');
      if(details){const info=node('small','',details);info.title=details;copy.append(info);}
      if(side==='cockpit'){
        const count=matches(skin).length;
        const notes=node('span','merge-row-notes');
        notes.append(node('small','merge-origin',tr(originLabel[origin(skin)])),
          node('small','merge-compat',count===0?tr('No matching exterior'):count+' '+tr(count===1?'matching exterior':'matching exteriors')));
        copy.append(notes);
      }
      row.append(photo(skin,side),copy);
      row.onclick=()=>select(side,skin);
      panel.list.append(row);
    }
  }
  function sync(){
    const busy=scanning||merging, source=currentCockpit(), available=matches(source);
    submit.disabled=busy||!source||!available.some(skin=>skin.id===selected.exterior);
    submitLabel.textContent=tr(merging?'Creating skin…':'Create skin');
    rescan.disabled=busy;open.hidden=!created;open.disabled=busy;
    form.setAttribute('aria-busy',String(busy));
    for(const side of roles){
      const panel=panels[side];
      panel.search.disabled=busy||(side==='exterior'&&!source);
      for(const row of panel.list.querySelectorAll<HTMLButtonElement>('button'))row.disabled=busy;
    }
    get<HTMLInputElement>('merge-match-only').disabled=busy;originPicker.disabled=busy;
    const target=available.find(skin=>skin.id===selected.exterior);
    selectedTile('cockpit',source);
    selectedTile('exterior',target);
  }
  async function refresh(){
    if(scanning||merging)return;
    scanning=true;readFailed=false;previews=new Map();
    for(const side of roles)delete picked[side].dataset.key;
    message('');
    roles.forEach(draw);sync();
    try{
      const [list,metadata]=await Promise.all([invoke<MergeOptions>('list_cockpit_merge_options',{}),loadMetadata().catch(()=>[])]);
      options=list;meta=new Map(metadata.map(item=>[item.id,item]));
      const source=currentCockpit();if(!source||!allowsCockpit(source))selected={cockpit:'',exterior:''};
      if(!options.cockpits.length)message(tr('Export a cockpit skin from the 3D editor, then rescan.'));
      else if(!options.cockpits.some(source=>matches(source).length))message(tr('Install an exterior skin for one of these aircraft, then rescan.'));
      else if(!created)message('');
      else message(lastCreated,'ok');
    }catch(e){
      options={cockpits:[],exteriors:[]};selected={cockpit:'',exterior:''};readFailed=true;
      message(tr('Could not read Live UserSkins.'),'error',e);
    }finally{scanning=false;roles.forEach(draw);sync();}
  }
  for(const side of roles)panels[side].search.oninput=()=>draw(side);
  rescan.onclick=()=>void refresh();
  open.onclick=()=>{
    if(!created||!lastFolder)return;
    void openSkinFolder(lastFolder,'live').catch(error=>message(tr('Skin saved, but the folder could not be opened.'),'error',error));
  };
  form.onsubmit=async(event)=>{
    event.preventDefault();
    const source=currentCockpit(), target=matches(source).find(skin=>skin.id===selected.exterior);
    if(scanning||merging||!source||!target)return;
    merging=true;created=false;void playSound('start');
    message(tr('Copying textures and combining skin rules…'));sync();
    try{
      const result=await invoke<MergeResult>('merge_cockpit_skin',{cockpitId:source.id,exteriorId:target.id});
      await copyCockpitPreviews(folder(source),result.name,source.id).catch(()=>{});
      lastFolder=result.name;
      lastCreated=tr('Created in Live UserSkins:')+' '+result.name;
      void openSkinFolderIfEnabled(result.name,'live').catch(error=>onIssue?.(error instanceof Error?error.message:String(error)));
      created=true;message(lastCreated,'ok');void playSound('done');onCreated();
    }catch(e){void playSound('error');message(tr('Could not create the combined skin.'),'error',e);}
    finally{merging=false;sync();}
  };
  return refresh;
}
