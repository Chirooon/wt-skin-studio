import {Channel,invoke} from '@tauri-apps/api/core';
import {tr} from './i18n';
import {canCacheRemotePreview,REMOTE_PREVIEW_CACHE_MS} from './aircraft-preview-cache';

type Choice={folder:string;aircraft:string;name:string};
type Target='live'|'dev';
export type PreviewAction={label:string;canRun:()=>boolean;run:(choice:Choice)=>void};
type PreviewActions={download?:PreviewAction;edit?:PreviewAction};
type Post={post_url:string;title:string;file_name:string;download_url:string;thumbnail_url:string;vehicle_slug?:string};
type Transfer={stage:string;received:number;total:number};
type Staged={stage:string;names:string[]};
type State={root:string;paused:boolean;target:Target};
const get=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const dialog=get<HTMLDialogElement>('aircraft-dialog');
const progress=get('aircraft-progress');
const transfer=get('aircraft-transfer');
const status=get('aircraft-status');
const toolbar=get('aircraft-toolbar');
const stage=get('aircraft-stage');
const options=get('aircraft-options');
const busy=get('aircraft-load');
const commit=get('aircraft-commit');
const downloadButton=get<HTMLButtonElement>('aircraft-download');
const editButton=get<HTMLButtonElement>('aircraft-edit');
const requestId=()=>crypto.randomUUID();

function native(slug:string,target:Target,folder?:string,previous?:number[]){
  return invoke<ArrayBuffer>('aircraft_preview',{id:requestId(),slug,target,folder:folder??null,previous:previous??null});
}

// The native reader checks the game, BLK mappings and file timestamps on
// every request. Keep one response for rapid changes in the installed list.
let lastPacket:ArrayBuffer|undefined,forgetPacket=0;
async function readAircraft(slug:string,target:Target,folder:string,signal:AbortSignal){
  const before=lastPacket;
  const previous=before?Array.from(new Uint32Array(before,0,2)):undefined;
  const packet=await native(slug,target,folder,previous);
  signal.throwIfAborted();
  let bytes=packet;
  if(before&&packet.byteLength===4){
    bytes=before;
  }else if(before&&previous&&new Uint32Array(packet,0,1)[0]===previous[0]){
    const meshLength=new Uint32Array(before,0,3)[2];
    const joined=new Uint8Array(packet.byteLength+meshLength);
    joined.set(new Uint8Array(packet,0,12));
    joined.set(new Uint8Array(before,12,meshLength),12);
    joined.set(new Uint8Array(packet,12),12+meshLength);
    bytes=joined.buffer;
  }
  clearTimeout(forgetPacket);
  lastPacket=bytes.byteLength<=48*1024*1024?bytes:undefined;
  forgetPacket=window.setTimeout(()=>{lastPacket=undefined;},45000);
  return bytes;
}
function call<T>(cmd:string,args:Record<string,unknown>){
  return invoke<T>('request',{id:requestId(),cmd,args});
}

export function setupAircraftPreview(
  state:()=>State,
  discover:(folders:string[],hint?:string)=>Promise<Choice[]>,
  nameOf:(slug:string)=>string,
  format:(size:number)=>string,
){
  let active:AbortController|undefined;
  let warmKey='',warmAt=0,warmTimer=0,warming=false;
  let cached:{key:string;bytes:ArrayBuffer;choice:Choice}|undefined;
  let expire=0;
  function resetActions(){
    commit.hidden=true;
    for(const button of [downloadButton,editButton]){
      button.hidden=true;button.disabled=true;button.onclick=null;
    }
  }
  function showActions(actions:PreviewActions,choice:Choice,signal:AbortSignal){
    if(signal.aborted||!dialog.open)return;
    for(const [button,action] of [[downloadButton,actions.download],[editButton,actions.edit]] as const){
      button.hidden=!action;
      button.disabled=!action||!action.canRun();
      if(!action)continue;
      button.querySelector('.aircraft-action-label')!.textContent=tr(action.label);
      button.onclick=()=>{
        if(signal.aborted||!dialog.open||!action.canRun())return;
        resetActions();
        active?.abort();
        dialog.close();
        action.run(choice);
      };
    }
    commit.hidden=downloadButton.hidden&&editButton.hidden;
  }
  function warmAircraft(slug:string,target:Target){
    const {root,paused}=state();
    if(!root||paused||!slug||dialog.open||warming)return;
    const key=[root,target,slug].join('|');
    if(warmKey===key&&performance.now()-warmAt<45000)return;
    clearTimeout(warmTimer);
    warmTimer=window.setTimeout(()=>{
      if(state().paused||state().root!==root||dialog.open)return;
      warming=true;warmKey=key;warmAt=performance.now();
      void native(slug,target).catch(()=>{if(key===warmKey)warmKey='';}).finally(()=>{warming=false;});
    },220);
  }
  function clearProgress(){
    progress.dataset.mode='activity';
    progress.style.removeProperty('--aircraft-load-value');
    for(const attribute of ['aria-valuemin','aria-valuemax','aria-valuenow','aria-valuetext'])progress.removeAttribute(attribute);
    transfer.textContent='';transfer.hidden=true;
  }
  function message(label:string){
    status.textContent=tr(label);
    clearProgress();progress.hidden=false;
  }
  function showTransfer(received:number,total:number){
    const done=Number.isFinite(received)?Math.max(0,received):0;
    const known=Number.isFinite(total)&&total>0;
    const bytes=known?Math.min(done,total):done;
    if(known){
      progress.dataset.mode='transfer';
      progress.style.setProperty('--aircraft-load-value',String(bytes/total));
      progress.setAttribute('aria-valuemin','0');
      progress.setAttribute('aria-valuemax',String(total));
      progress.setAttribute('aria-valuenow',String(bytes));
    }else if(progress.dataset.mode!=='activity')clearProgress();
    transfer.textContent=known?format(bytes)+' / '+format(total):done?format(done):'';
    transfer.hidden=!transfer.textContent;
    if(!transfer.hidden)progress.setAttribute('aria-valuetext',transfer.textContent);
    else progress.removeAttribute('aria-valuetext');
  }
  function choose(choices:Choice[],signal:AbortSignal){
    if(!choices.length)throw Error(tr('No aircraft skin found in this folder.'));
    if(choices.length===1)return Promise.resolve(choices[0]);
    message('Choose a skin to preview');
    progress.hidden=true;
    return new Promise<Choice>((resolve,reject)=>{
      signal.addEventListener('abort',()=>reject(Error('Cancelled')),{once:true});
      for(const choice of choices){
        const button=document.createElement('button');
        button.type='button';button.className='ghost';
        button.textContent=nameOf(choice.aircraft)+(choices.some(other=>other.folder!==choice.folder)?' · '+choice.name:'');
        button.onclick=()=>{options.replaceChildren();resolve(choice);};
        options.append(button);
      }
    });
  }
  async function download(p:Post,signal:AbortSignal){
    const id=requestId();
    const onEvent=new Channel<Transfer>();
    const cancel=()=>{void call('cancel',{id}).catch(()=>{});};
    signal.addEventListener('abort',cancel,{once:true});
    message('Downloading for preview only…');
    onEvent.onmessage=e=>{
      if(signal.aborted)return;
      if(e.stage==='Preparing cockpit'){message('Reading skin files…');return;}
      showTransfer(e.received,e.total);
    };
    try{
      return await invoke<Staged>('request_progress',{id,cmd:'download',onEvent,args:{
        url:p.download_url,post:p.post_url,title:p.title,fileName:p.file_name,thumbnail:p.thumbnail_url,
        target:'live',vehicle:p.vehicle_slug??'',details:true,cockpit_stage:true,
      }});
    }finally{signal.removeEventListener('abort',cancel);}
  }
  async function open(title:string,target:Target,local:Choice[]|undefined,post?:Post,folders:string[]=[],actions:PreviewActions={}){
    if(dialog.open||state().paused)return;
    clearTimeout(warmTimer);
    active?.abort();
    active=new AbortController();
    const signal=active.signal;
    let token:string|undefined;
    const remote=post&&!folders.length;
    const key=remote?[state().root,post.post_url,post.download_url,post.vehicle_slug].join('|'):'';
    if(key&&cached&&cached.key!==key){cached=undefined;clearTimeout(expire);}
    const hit=key&&cached?.key===key?cached:undefined;
    const check=()=>signal.throwIfAborted();
    toolbar.hidden=true;busy.hidden=false;options.replaceChildren();resetActions();
    let completedChoice:Choice|undefined;
    get('aircraft-name').textContent=title;get('aircraft-label').textContent=tr('3D preview');
    message('Preparing aircraft…');
    dialog.showModal();
    try{
      const viewer=import('./aircraft-viewer');
      void viewer.then(v=>{if(!signal.aborted)v.prepareLighting();}).catch(()=>{});
      let choice:Choice;
      let bytes:ArrayBuffer;
      if(hit){
        ({bytes,choice}=hit);
      }else{
        if(remote){
          if(post.vehicle_slug&&!warming)void native(post.vehicle_slug,'live').catch(()=>{});
          const result=await download(post,signal);
          token=result.stage;folders=result.names;
          check();
        }
        const choices=local??await discover(folders,post?.vehicle_slug);
        check();
        choice=await choose(choices,signal);
        check();
        message('Applying exterior paint…');
        bytes=await readAircraft(choice.aircraft,target,choice.folder,signal);
        check();
        if(canCacheRemotePreview(key,choices.length,bytes.byteLength)){
          cached={key,choice,bytes};
          clearTimeout(expire);
          expire=window.setTimeout(()=>{cached=undefined;},REMOTE_PREVIEW_CACHE_MS);
        }
      }
      const {mountAircraft}=await viewer;
      check();
      const packetHeader=new DataView(bytes);
      const flags=packetHeader.getUint32(12+packetHeader.getUint32(8,true),true);
      const label=flags&0x80000000?'Stock colours only — skin textures unavailable':flags&0x40000000?'Some textures use stock colours':'Preview lighting';
      const subtitle=get('aircraft-label');
      const badge=document.createElement('span');
      badge.textContent=tr(label);
      badge.className=flags&0x80000000?'aircraft-texture-warning is-missing':flags&0x40000000?'aircraft-texture-warning':'aircraft-lighting-label';
      subtitle.replaceChildren(document.createTextNode(nameOf(choice.aircraft)),badge);
      toolbar.hidden=false;
      const dispose=mountAircraft(stage,bytes,toolbar);
      signal.addEventListener('abort',dispose,{once:true});
      busy.hidden=true;clearProgress();completedChoice=choice;
    }catch(error){
      if(signal.aborted)return;
      toolbar.hidden=true;clearProgress();progress.hidden=true;
      status.textContent=tr(error instanceof Error?error.message:String(error));
      const retry=document.createElement('button');
      retry.className='ghost';retry.textContent=tr('Retry');
      retry.onclick=()=>{
        dialog.close();
        void open(title,target,local,post,remote?[]:folders,actions);
      };
      options.replaceChildren(retry);
    }finally{
      if(token)await call('finish_cockpit_stage',{stage:token}).catch(()=>{});
      if(completedChoice)showActions(actions,completedChoice,signal);
    }
  }
  get('aircraft-close').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{
    if(dialog.open)return;
    active?.abort();active=undefined;resetActions();clearProgress();progress.hidden=true;options.replaceChildren();stage.replaceChildren();
  });
  window.addEventListener('studio-match-mode',()=>{
    if(!state().paused)return;
    if(dialog.open)dialog.close();
    cached=undefined;lastPacket=undefined;clearTimeout(expire);clearTimeout(forgetPacket);clearTimeout(warmTimer);
  });
  return {warmAircraft,
    previewInstalled:(item:{id:string;title:string},planes:{slug:string}[],target:Target,actions:PreviewActions={})=>
      open(item.title,target,planes.map(v=>({aircraft:v.slug,name:item.title,folder:item.id})),undefined,[],actions),
    previewPost:(post:Post,folders:string[],actions:PreviewActions={})=>open(post.title,'live',undefined,post,folders,actions),
  };
}
