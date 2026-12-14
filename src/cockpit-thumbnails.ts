const database='wt-studio-cockpit-previews';
const bucket='previews';
let opening:Promise<IDBDatabase>|undefined;
function db(){
  return opening??=new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open(database,1);
    req.onupgradeneeded=()=>req.result.createObjectStore(bucket);
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}
export async function cockpitPreview(id:string):Promise<Blob|undefined>{
  const store=(await db()).transaction(bucket,'readonly').objectStore(bucket);
  return new Promise((resolve,reject)=>{
    const req=store.get(id);
    req.onsuccess=()=>resolve(req.result instanceof Blob?req.result:undefined);
    req.onerror=()=>reject(req.error);
  });
}
export function captureCockpitPreview(canvas:HTMLCanvasElement){
  const small=document.createElement('canvas'), scale=Math.min(1,420/canvas.width,260/canvas.height);
  small.width=Math.max(1,Math.round(canvas.width*scale));small.height=Math.max(1,Math.round(canvas.height*scale));
  const ctx=small.getContext('2d');if(!ctx)return Promise.resolve<Blob|null>(null);
  ctx.drawImage(canvas,0,0,small.width,small.height);
  return new Promise<Blob|null>(resolve=>small.toBlob(resolve,'image/webp',0.84));
}
export async function storeCockpitPreview(id:string, thumb:Blob){
  const tx=(await db()).transaction(bucket,'readwrite');
  tx.objectStore(bucket).put(thumb,id);
  await new Promise<void>((resolve,reject)=>{
    tx.oncomplete=()=>resolve();
    tx.onerror=()=>reject(tx.error);
    tx.onabort=()=>reject(tx.error);
  });
}
