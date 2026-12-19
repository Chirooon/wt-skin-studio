import * as T from 'three';
import {makeEffectUniforms,type PhotoEffects} from './cockpit-effects';
import {createPhotoDepth,photoProjector,projectionUniforms,type PhotoPlacement} from './cockpit-projection';

type PhotoSurface=T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;
type PreviewPlacement=PhotoPlacement&{mesh:PhotoSurface};
export type PhotoPreviewFrame={key:object;placement:PreviewPlacement;photo:T.Texture;angle:number;width:number;height:number;effects:PhotoEffects};

const globals=/\b(?:studio\w+|photo(?:Opacity|Vignette|Feather|Exposure|Saturation|Frame|Scratches|Wear)|applyPhotoEffects)\b/g;
const perLayer=projectionUniforms
  .replace('varying vec4 studioProjected;','uniform mat4 studioProjector;')
  .replace('varying vec3 studioPosition;','')
  .replace('varying vec3 studioNormal;','')
  .replace('vec3 p=studioProjected.xyz','vec4 studioProjected=studioProjector*vec4(studioPosition,1.0);\n  vec3 p=studioProjected.xyz');
const name=(id:string,i:number)=>id+'_'+i;
const localName=(id:string,i:number)=>id==='studioPosition'||id==='studioNormal'?id:name(id,i);
type Coat={original:T.MeshStandardMaterial;material:T.MeshStandardMaterial;count:number;slots:Record<string,T.IUniform>[]};
export function createPhotoPreview(renderer:T.WebGLRenderer,occluders:T.Mesh[]){
  const depths=new Map<object,{depth:ReturnType<typeof createPhotoDepth>;view?:T.Matrix4}>();
  const coats=new Map<PhotoSurface,Coat>();
  let pending:PhotoPreviewFrame[]|undefined;
  const clearCoat=(mesh:PhotoSurface,coat:Coat)=>{mesh.material=coat.original;coat.material.dispose();coats.delete(mesh);};
  function coatMesh(mesh:PhotoSurface,count:number){
    const stale=coats.get(mesh);
    if(stale?.count===count)return stale;
    if(stale)clearCoat(mesh,stale);
    const original=mesh.material, material=original.clone();
    const coat:Coat={original,material,count,slots:[]};
    material.customProgramCacheKey=()=> 'studio-cockpit-project-v1-'+count;
    material.onBeforeCompile=shader=>{
      coat.slots.forEach((slot,i)=>Object.entries(slot).forEach(([key,value])=>{shader.uniforms[name(key,i)]=value;}));
      shader.vertexShader='varying vec3 studioPosition; varying vec3 studioNormal;\n'+shader.vertexShader.replace('#include <project_vertex>',`
        vec4 studioWorld=modelMatrix*vec4(transformed,1.0);
        studioPosition=studioWorld.xyz;
        studioNormal=normalize(mat3(modelMatrix)*objectNormal);
        #include <project_vertex>
      `);
      const blocks=coat.slots.map((_,i)=>perLayer.replace(globals,id=>localName(id,i))).join('\n');
      const overlays=coat.slots.map((_,i)=>`vec4 overlay${i}=studioPhotoSample_${i}(); diffuseColor.rgb=mix(diffuseColor.rgb,overlay${i}.rgb*diffuse,overlay${i}.a);`).join('\n');
      shader.fragmentShader='varying vec3 studioPosition; varying vec3 studioNormal;\n'+blocks+
        shader.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\n'+overlays);
    };
    mesh.material=material;coats.set(mesh,coat);
    return coat;
  }
  function update(){
    if(!pending)return;
    const frames=pending.filter(f=>f.effects.opacity>0);
    pending=undefined;
    const keys=new Set(frames.map(f=>f.key));
    for(const [key,state] of depths)if(!keys.has(key)){state.depth.dispose();depths.delete(key);}
    const groups=new Map<PhotoSurface,Record<string,T.IUniform>[]>();
    for(const f of frames){
      const {key,placement,photo,angle,width,height,effects}=f;
      const projection=photoProjector(placement,angle,width,height);
      let state=depths.get(key);
      if(!state){state={depth:createPhotoDepth(renderer,occluders)};depths.set(key,state);}
      if(!state.view?.equals(projection.view)){state.depth.render(projection.camera);state.view=projection.view;}
      const group=groups.get(placement.mesh)??[];
      group.push({...makeEffectUniforms(effects),studioProjector:{value:projection.view},studioDepth:{value:state.depth.texture},
        studioPhoto:{value:photo},studioCenter:{value:placement.point},studioFacing:{value:projection.normal},
        studioThickness:{value:projection.thickness/2},studioBias:{value:projection.bias}});
      groups.set(placement.mesh,group);
    }
    for(const [mesh,coat] of coats)if(!groups.has(mesh))clearCoat(mesh,coat);
    for(const [mesh,slots] of groups){
      const coat=coatMesh(mesh,slots.length);
      slots.forEach((slot,i)=>{
        const previous=coat.slots[i];
        if(!previous)coat.slots[i]=slot;
        else for(const [key,uniform] of Object.entries(slot))previous[key].value=uniform.value;
      });
    }
  }
  return {
    set(frames:PhotoPreviewFrame[]){pending=frames;},
    update,
    dispose(){
      pending=undefined;
      for(const [mesh,coat] of coats)clearCoat(mesh,coat);
      for(const state of depths.values())state.depth.dispose();
      depths.clear();
    },
  };
}
