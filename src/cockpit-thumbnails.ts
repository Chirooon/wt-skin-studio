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
export function captureCockpitPreview(canvas:HTMLCanvasElement|ImageBitmap,flipY=false,maxWidth=420,maxHeight=260){
  const small=document.createElement('canvas'), scale=Math.min(1,maxWidth/canvas.width,maxHeight/canvas.height);
  small.width=Math.max(1,Math.round(canvas.width*scale));small.height=Math.max(1,Math.round(canvas.height*scale));
  const ctx=small.getContext('2d');if(!ctx)return Promise.resolve<Blob|null>(null);
  if(flipY){ctx.translate(0,small.height);ctx.scale(1,-1);}
  ctx.drawImage(canvas,0,0,small.width,small.height);
  return new Promise<Blob|null>(resolve=>small.toBlob(resolve,'image/webp',0.84));
}
const uploadKey=(id:string)=>'uploaded-photo:'+id;
export function uploadedCockpitPreview(id:string){
  return cockpitPreview(uploadKey(id));
}
export function storeUploadedCockpitPreview(id:string,thumb:Blob){
  return storeCockpitPreview(uploadKey(id),thumb);
}
const largeKey=(id:string)=>'large-photo:'+id;
export function cockpitLargePreview(id:string){
  return cockpitPreview(largeKey(id));
}
export function storeCockpitLargePreview(id:string,blob:Blob){
  return storeCockpitPreview(largeKey(id),blob);
}
export async function copyCockpitPreviews(source:string,target:string,snapshotId=source){
  const [upload,preview,large]=await Promise.all([uploadedCockpitPreview(source),cockpitPreview(snapshotId),cockpitLargePreview(source)]);
  await Promise.all([
    upload?storeUploadedCockpitPreview(target,upload):undefined,
    preview?storeCockpitPreview(target,preview):undefined,
    large?storeCockpitLargePreview(target,large):undefined,
  ]);
}
export async function forgetCockpitPreviews(ids:string[]){
  const tx=(await db()).transaction(bucket,'readwrite');
  const store=tx.objectStore(bucket);
  for(const id of ids){store.delete(id);store.delete(uploadKey(id));store.delete(largeKey(id));}
  await new Promise<void>((resolve,reject)=>{
    tx.oncomplete=()=>resolve();
    tx.onerror=()=>reject(tx.error);
    tx.onabort=()=>reject(tx.error);
  });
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
