import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Channel,invoke} from '@tauri-apps/api/core';
import {captureCockpitPreview} from './cockpit-thumbnails';

type Material=T.MeshStandardMaterial;
const bytes=(value:ArrayBuffer|number[])=>value instanceof ArrayBuffer?value:Uint8Array.from(value).buffer;
let serial=0;

export async function renderInstalledCockpitSnapshot(folder:string,slug:string,keepGoing:()=>boolean):Promise<Blob|undefined>{
  if(!keepGoing())return;
  let root:T.Group|undefined, renderer:T.WebGLRenderer|undefined;
  const textures=new Set<T.Texture>(), bitmaps=new Set<ImageBitmap>(), materials=new Set<T.Material>();
  const geometries=new Set<T.BufferGeometry>();
  try{
    const received=await invoke<ArrayBuffer|number[]>('open_cockpit_preview',{
      id:'snapshot-'+Date.now()+'-'+(++serial),slug,onProgress:new Channel<number>(()=>{}),
    });
    if(!keepGoing())return;
    root=(await new GLTFLoader().parseAsync(bytes(received),'')).scene;
    root.updateMatrixWorld(true);
    const whole=new T.Box3().setFromObject(root).getCenter(new T.Vector3());
    const assets=new Map<string,Set<Material>>(), gauges:T.Vector3[]=[];
    const visibleBounds=new T.Box3(), bodyBounds=new T.Box3();
    root.traverse(obj=>{
      if(!(obj instanceof T.Mesh))return;
      geometries.add(obj.geometry);
      for(const mat of Array.isArray(obj.material)?obj.material:[obj.material]){
        materials.add(mat);
        for(const value of Object.values(mat))if(value instanceof T.Texture)textures.add(value);
      }
      const mat=obj.material;
      if(!(mat instanceof T.MeshStandardMaterial)||!mat.map){obj.visible=false;return;}
      if(/_gauge_/.test(mat.userData.stockSource??''))gauges.push(new T.Box3().setFromObject(obj).getCenter(new T.Vector3()));
      const asset=mat.userData.cockpitTexture;
      if(typeof asset!=='string'||!obj.geometry.getAttribute('uv'))return;
      const bounds=new T.Box3().setFromObject(obj);
      visibleBounds.union(bounds);
      if(/cockpit.*_c$/.test(asset))bodyBounds.union(bounds);
      const uses=assets.get(asset)??new Set<Material>();
      uses.add(mat);assets.set(asset,uses);
    });
    if(!keepGoing())return;
    let applied=0;
    for(const [asset,uses] of assets){
      let response:ArrayBuffer|number[];
      try{response=await invoke<ArrayBuffer|number[]>('read_skin_cockpit_texture',{folder,slug,asset});}
      catch{if(!keepGoing())return;continue;}
      if(!keepGoing())return;
      const data=bytes(response);
      if(!data.byteLength)continue;
      let bmp:ImageBitmap;
      try{bmp=await createImageBitmap(new Blob([data],{type:'image/png'}),{
        imageOrientation:'from-image',premultiplyAlpha:'none',colorSpaceConversion:'none',
      });}catch{continue;}
      bitmaps.add(bmp);
      if(!keepGoing())return;
      for(const mat of uses){
        const replacement=mat.map!.clone();
        replacement.source=new T.Source(bmp);
        replacement.flipY=false;
        replacement.needsUpdate=true;
        textures.add(replacement);
        mat.map=replacement;
        mat.needsUpdate=true;
      }
      applied++;
    }
    if(!applied||!keepGoing())return;
    const box=bodyBounds.isEmpty()?visibleBounds:bodyBounds;
    const center=box.getCenter(new T.Vector3()),dims=box.getSize(new T.Vector3());
    const radius=dims.length()*.5;
    if(!Number.isFinite(radius)||radius<=0)return;
    const camera=new T.PerspectiveCamera(54,420/260,Math.max(.005,radius*.005),radius*25);
    const forward=center.clone().sub(whole);forward.y=0;
    const yaw=forward.lengthSq()>.05?Math.atan2(-forward.x,-forward.z):0;
    const direction=new T.Vector3(Math.sin(yaw),0,Math.cos(yaw));
    const cabin=Math.min(dims.x,dims.z);
    const focus=center.clone().addScaledVector(direction,-Math.max(.30,cabin*.47));
    focus.y+=dims.y*.04;
    camera.position.copy(center).addScaledVector(direction,Math.max(.35,cabin*.52));
    camera.position.y+=dims.y*.14;
    if(gauges.length>=3&&forward.lengthSq()>.05){
      const f=forward.normalize();
      const near=gauges.sort((a,b)=>b.dot(f)-a.dot(f)).slice(0,Math.ceil(gauges.length*.70));
      const panel=near.reduce((v,p)=>v.add(p),new T.Vector3()).multiplyScalar(1/near.length);
      camera.position.copy(panel).addScaledVector(direction,Math.max(.52,cabin*.43));
      camera.position.y+=dims.y*.16;
      focus.copy(panel);focus.y+=dims.y*.02;
    }
    camera.lookAt(focus);
    const scene=new T.Scene();scene.background=new T.Color('#131820');
    const key=new T.DirectionalLight('#fff5e7',2);key.position.set(1,4,3);
    scene.add(root,new T.HemisphereLight('#f0f3ff','#667480',2.45),key);
    renderer=new T.WebGLRenderer({antialias:true,alpha:false});
    renderer.setSize(420,260,false);
    renderer.render(scene,camera);
    const still=await captureCockpitPreview(renderer.domElement);
    return keepGoing()?still??undefined:undefined;
  }finally{
    for(const geo of geometries)geo.dispose();
    for(const mat of materials)mat.dispose();
    for(const texture of textures){
      const image=texture.image;
      if(image instanceof ImageBitmap)bitmaps.add(image);
      texture.dispose();
    }
    for(const bmp of bitmaps)bmp.close();
    renderer?.dispose();
    renderer?.forceContextLoss();
  }
}