import {invoke} from '@tauri-apps/api/core';
import {cockpitPreview,storeCockpitPreview} from './cockpit-thumbnails';

type Snapshot={id:string;folder:string;slug?:string};
type Work={element:HTMLElement;data:Snapshot;display:(blob:Blob)=>void;visible:boolean};
const scheduled=new Map<HTMLElement,Work>();
const unavailable=new Set<string>();
let observer:IntersectionObserver|undefined;
let started=false, busy=false, timer=0;

function canWork(){
  return !document.hidden&&document.hasFocus()&&!document.documentElement.hasAttribute('data-match-paused')&&
    !document.querySelector('.cockpit-editor:modal');
}

function wake(){
  if(timer||busy||!canWork())return;
  timer=window.setTimeout(()=>{timer=0;void renderNext();},380);
}

function remove(element:HTMLElement){
  observer?.unobserve(element);
  scheduled.delete(element);
}

async function renderNext(){
  if(busy||!canWork())return;
  for(const element of scheduled.keys())if(!element.isConnected)remove(element);
  const next=[...scheduled.values()].find(job=>job.visible);
  if(!next)return;
  busy=true;
  const {data}=next;
  const keepGoing=()=>canWork()&&[...scheduled.values()].some(job=>job.visible&&job.element.isConnected&&job.data.id===data.id);
  let result:Blob|undefined;
  let discard=false;
  try{
    result=await cockpitPreview(data.id);
    if(!result&&keepGoing()&&!unavailable.has(data.id)){
      const inspected=data.slug?{aircraft:data.slug,overrides:true}:
        await invoke<{aircraft:string;overrides:boolean}>('inspect_skin_cockpit',{folder:data.folder,slug:null});
      if(!inspected.overrides)discard=true;
      else if(keepGoing()){
        const {renderInstalledCockpitSnapshot}=await import('./cockpit-snapshot');
        if(keepGoing()){
          result=await renderInstalledCockpitSnapshot(data.folder,inspected.aircraft,keepGoing);
          if(result)await storeCockpitPreview(data.id,result).catch(()=>{});
          else if(keepGoing())discard=true;
        }
      }
    }
  }catch{discard=keepGoing();}
  finally{
    if(discard)unavailable.add(data.id);
    if(result||unavailable.has(data.id)){
      for(const job of scheduled.values())if(job.data.id===data.id){
        remove(job.element);
        if(result&&job.element.isConnected)job.display(result);
      }
    }
    busy=false;
    wake();
  }
}

export function queueCockpitSnapshot(element:HTMLElement,data:Snapshot,display:(blob:Blob)=>void){
  if(unavailable.has(data.id))return;
  if(!started){
    started=true;
    observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        const el=entry.target as HTMLElement;
        const job=scheduled.get(el);
        if(!job)continue;
        if(!el.isConnected)remove(el);
        else job.visible=entry.isIntersecting;
      }
      wake();
    });
    window.addEventListener('focus',wake);
    window.addEventListener('studio-match-mode',wake);
    document.addEventListener('visibilitychange',wake);
    document.addEventListener('close',wake,true);
  }
  scheduled.set(element,{element,data,display,visible:false});
  observer!.observe(element);
}
