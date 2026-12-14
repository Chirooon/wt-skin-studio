import * as T from 'three';
import {effectUniforms} from './cockpit-effects';

export type PhotoPlacement={mesh:T.Mesh;point:T.Vector3;normal:T.Vector3};

export const projectionUniforms=effectUniforms+`
uniform sampler2D studioDepth;
uniform sampler2D studioPhoto;
uniform vec3 studioCenter;
uniform vec3 studioFacing;
uniform float studioThickness;
uniform float studioBias;
varying vec4 studioProjected;
varying vec3 studioPosition;
varying vec3 studioNormal;
vec4 studioPhotoSample(){
  vec3 p=studioProjected.xyz/studioProjected.w*0.5+0.5;
  vec2 uv=clamp(p.xy,0.0,1.0);
  vec4 c=applyPhotoEffects(texture2D(studioPhoto,uv),p.xy);
  if(p.z<0.0||p.z>1.0||abs(dot(studioPosition-studioCenter,studioFacing))>studioThickness||
    dot(normalize(studioNormal),studioFacing)<0.30)return vec4(0.0);
  if(p.z>texture2D(studioDepth,uv).r+studioBias||c.a<0.002)return vec4(0.0);
  return c;
}
`;

export const projectionVaryings=`
uniform mat4 studioProjector;
varying vec4 studioProjected;
varying vec3 studioPosition;
varying vec3 studioNormal;
`;

export function photoProjector(selection:PhotoPlacement,angle:number,width:number,height:number){
  const side=Math.max(width,height);
  const thickness=Math.min(0.028,Math.max(0.008,width*0.16));
  const normal=selection.normal.clone().normalize();
  const orientation=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,0,1),normal);
  orientation.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),angle));
  const camera=new T.OrthographicCamera(-width/2,width/2,height/2,-height/2,0.001,side+thickness*2);
  camera.position.copy(selection.point).addScaledVector(normal,thickness*0.66+0.002);
  camera.quaternion.copy(orientation);
  camera.updateMatrixWorld(true);
  return {camera,view:new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),
    normal,thickness,bias:0.0015/(side+thickness*2)};
}

export function createPhotoDepth(renderer:T.WebGLRenderer,occluders:T.Mesh[]){
  const size=Math.min(2048,renderer.capabilities.maxTextureSize);
  const target=new T.WebGLRenderTarget(size,size,{depthBuffer:true,minFilter:T.NearestFilter,magFilter:T.NearestFilter});
  target.depthTexture=new T.DepthTexture(size,size,T.UnsignedIntType);
  target.depthTexture.minFilter=T.NearestFilter;
  target.depthTexture.magFilter=T.NearestFilter;
  const material=new T.MeshDepthMaterial({side:T.DoubleSide});
  const scene=new T.Scene();
  for(const sample of occluders){
    const copy=new T.Mesh(sample.geometry,material);
    copy.matrixAutoUpdate=false;
    copy.matrix.copy(sample.matrixWorld);
    copy.frustumCulled=false;
    scene.add(copy);
  }
  return {
    texture:target.depthTexture,
    render(camera:T.Camera){
      const previous=renderer.getRenderTarget(), color=renderer.getClearColor(new T.Color());
      const alpha=renderer.getClearAlpha(), auto=renderer.autoClear;
      try{
        renderer.autoClear=false;
        renderer.setRenderTarget(target);renderer.setClearColor(0,0);renderer.clear(true,true,false);
        renderer.render(scene,camera);
      }finally{
        renderer.setRenderTarget(previous);renderer.setClearColor(color,alpha);renderer.autoClear=auto;
      }
    },
    dispose(){target.dispose();material.dispose();},
  };
}