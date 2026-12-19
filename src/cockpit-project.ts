import {photoFrames,type PhotoFrame} from './cockpit-effects';

export const PHOTO_LIMIT=4;
export const PHOTO_BYTES=24*1024*1024;
export const PROJECT_BYTES=48*1024*1024;
export const PROJECT_SOURCE_BYTES=PROJECT_BYTES-64*1024;
export const MASK_BYTES=128*1024*1024;
export const ranges = [
  {id:'size', label:'Width', min:0, max:1000, value:606, step:1},
  {id:'rotate', label:'Rotation', min:-180, max:180, value:0, step:1},
  {id:'opacity', label:'Opacity', min:0, max:100, value:100, step:1},
  {id:'vignette', label:'Vignette', min:0, max:100, value:0, step:1},
  {id:'feather', label:'Soft edges', min:0, max:25, value:0, step:1},
  {id:'exposure', label:'Exposure', min:-2, max:2, value:0, step:0.1},
  {id:'saturation', label:'Saturation', min:0, max:175, value:100, step:1},
  {id:'scratches', label:'Scratches', min:0, max:100, value:0, step:1},
  {id:'wear', label:'Wear', min:0, max:100, value:0, step:1},
] as const;
export type RangeId=typeof ranges[number]['id'];
export type PhotoValues=Record<RangeId,number>;
export const photoDefaults=()=>Object.fromEntries(ranges.map(({id,value})=>[id,value])) as PhotoValues;
type Vec3=[number,number,number];
export type SavedLayer={name:string;mime:string;source:string;mesh:number;asset:string;geometry:[number,number];signature:string;point:Vec3;normal:Vec3;values:PhotoValues;frame:PhotoFrame};
export type CockpitProject={version:1;aircraft:string;layers:SavedLayer[]};
export const PHOTO_MIMES=['image/png','image/jpeg','image/webp','image/avif'] as const;
const record=(o:unknown):o is Record<string,unknown>=>!!o&&typeof o==='object'&&!Array.isArray(o);
const vec=(o:unknown):o is Vec3=>Array.isArray(o)&&o.length===3&&o.every(n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<10000);
export function parseCockpitProject(raw:unknown,aircraft:string):CockpitProject {
  if(!record(raw)||raw.version!==1||raw.aircraft!==aircraft||!Array.isArray(raw.layers)||raw.layers.length>PHOTO_LIMIT)throw new Error('This cockpit project does not match the aircraft.');
  const layers=raw.layers.map((o:unknown):SavedLayer=>{
    if(!record(o)||typeof o.name!=='string'||!o.name.length||o.name.length>240||
      typeof o.mime!=='string'||!PHOTO_MIMES.some(m=>m===o.mime)||
      typeof o.source!=='string'||!o.source.length||o.source.length%4!==0||o.source.length>Math.ceil(PHOTO_BYTES/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(o.source)||
      typeof o.mesh!=='number'||!Number.isSafeInteger(o.mesh)||o.mesh<0||
      typeof o.asset!=='string'||!/^[a-z0-9][a-z0-9_-]{0,119}$/.test(o.asset)||
      !Array.isArray(o.geometry)||o.geometry.length!==2||!o.geometry.every(x=>Number.isSafeInteger(x)&&x>=0)||
      typeof o.signature!=='string'||!/^[a-f0-9]{8}$/.test(o.signature)||!vec(o.point)||!vec(o.normal)||Math.abs(Math.hypot(...o.normal)-1)>0.01||
      !record(o.values)||!photoFrames.some(f=>f.id===o.frame))throw new Error('A saved photo could not be restored.');
    const values=photoDefaults();
    for(const {id,min,max} of ranges){
      const n=o.values[id];
      if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)throw new Error('A saved photo has invalid adjustments.');
      values[id]=n;
    }
    return {name:o.name,mime:o.mime,source:o.source,mesh:o.mesh,asset:o.asset,geometry:[o.geometry[0],o.geometry[1]],signature:o.signature,point:o.point,normal:o.normal,values,frame:o.frame as PhotoFrame};
  });
  if(layers.reduce((sum,layer)=>sum+layer.source.length,0)>PROJECT_SOURCE_BYTES)throw new Error('The saved photos exceed the combined project limit.');
  return {version:1,aircraft,layers};
}

export function readPhotoSource(file:File):Promise<string>{
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('Could not read the photo.'));
    reader.onload=()=>resolve(String(reader.result).split(',',2)[1]??'');
    reader.readAsDataURL(file);
  });
}

export function restorePhotoSource(source:string,mime:string):Blob{
  const raw=atob(source);
  if(raw.length>PHOTO_BYTES)throw new Error('A saved photo exceeds 24 MiB.');
  const bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  return new Blob([bytes],{type:mime});
}
