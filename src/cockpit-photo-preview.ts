import * as T from 'three';
import {makeEffectUniforms,type PhotoEffects} from './cockpit-effects';
import {createPhotoDepth,photoProjector,projectionUniforms,projectionVaryings,type PhotoPlacement} from './cockpit-projection';

type PhotoSurface=T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;
type PreviewPlacement=PhotoPlacement&{mesh:PhotoSurface};
type Frame={placement:PreviewPlacement;photo:T.Texture;angle:number;width:number;height:number;effects:PhotoEffects};

export function createPhotoPreview(renderer:T.WebGLRenderer,occluders:T.Mesh[]){
  let depth:ReturnType<typeof createPhotoDepth>|undefined;
  let active:PhotoSurface|undefined, original:T.MeshStandardMaterial|undefined, coated:T.MeshStandardMaterial|undefined;
  let pending:Frame|undefined, lastProjection:T.Matrix4|undefined;
  const uniforms={
    ...makeEffectUniforms({opacity:1,vignette:0,feather:0,exposure:0}),
    studioProjector:{value:new T.Matrix4()},studioDepth:{value:null as T.DepthTexture|null},
    studioPhoto:{value:null as T.Texture|null},studioCenter:{value:new T.Vector3()},
    studioFacing:{value:new T.Vector3()},studioThickness:{value:0},studioBias:{value:0},
  };
  function reset(){
    if(active&&original)active.material=original;
    coated?.dispose();
    active=undefined;original=undefined;coated=undefined;
  }
  function coat(mesh:PhotoSurface){
    if(active===mesh)return;
    reset();
    active=mesh;original=mesh.material;
    coated=original.clone();
    coated.customProgramCacheKey=()=> 'studio-cockpit-photo-v1';
    coated.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,uniforms);
      shader.vertexShader=projectionVaryings+shader.vertexShader.replace('#include <project_vertex>',`
        vec4 studioWorld=modelMatrix*vec4(transformed,1.0);
        studioPosition=studioWorld.xyz;
        studioNormal=normalize(mat3(modelMatrix)*objectNormal);
        studioProjected=studioProjector*studioWorld;
        #include <project_vertex>
      `);
      shader.fragmentShader=projectionUniforms+shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        vec4 studioOverlay=studioPhotoSample();
        diffuseColor.rgb=mix(diffuseColor.rgb,studioOverlay.rgb*diffuse,studioOverlay.a);
      `);
    };
    mesh.material=coated;
  }
  function update(){
    if(!pending)return;
    const {placement,photo,angle,width,height,effects}=pending;
    pending=undefined;
    if(effects.opacity<=0){reset();return;}
    const projection=photoProjector(placement,angle,width,height);
    if(!depth)depth=createPhotoDepth(renderer,occluders);
    if(!lastProjection?.equals(projection.view)){
      depth.render(projection.camera);
      lastProjection=projection.view;
    }
    const next=makeEffectUniforms(effects);
    for(const key of Object.keys(next) as (keyof typeof next)[])uniforms[key].value=next[key].value;
    uniforms.studioPhoto.value=photo;uniforms.studioDepth.value=depth.texture;
    uniforms.studioProjector.value.copy(projection.view);
    uniforms.studioCenter.value.copy(placement.point);
    uniforms.studioFacing.value.copy(projection.normal);
    uniforms.studioThickness.value=projection.thickness/2;
    uniforms.studioBias.value=projection.bias;
    coat(placement.mesh);
  }
  return {
    set(placement:PreviewPlacement,photo:T.Texture,angle:number,width:number,height:number,effects:PhotoEffects){
      pending={placement,photo,angle,width,height,effects};
    },
    update,
    clear(){pending=undefined;reset();},
    dispose(){pending=undefined;reset();depth?.dispose();depth=undefined;},
  };
}