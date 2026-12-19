import * as T from 'three';
import {makeEffectUniforms,type PhotoEffects} from './cockpit-effects';
import {restorePhotoAcutance} from './cockpit-detail';
import {createPhotoDepth,photoProjector,projectionUniforms,projectionVaryings,type PhotoPlacement} from './cockpit-projection';
export function photoAtlasSize(width:number,height:number,maxSide=4096):[number,number]{
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||Math.max(width,height)>8192)throw new Error("Invalid cockpit atlas size.");
  const longest=Math.max(width,height), limit=Math.min(4096,maxSide);
  let scale=1;
  while(longest*scale*2<=limit)scale*=2;
  return [width*scale,height*scale];
}
export type ProjectedPatch={x:number;y:number;width:number;height:number;rgba:Uint8Array};

export function bakePatch(renderer:T.WebGLRenderer,occluders:T.Mesh[],selection:PhotoPlacement,
  photo:T.Texture,angle:number,width:number,height:number,texWidth:number,texHeight:number,effects:PhotoEffects):ProjectedPatch{
  const projection=photoProjector(selection,angle,width,height);
  const projector=projection.camera;
  const depth=createPhotoDepth(renderer,occluders);
  const tileSize=Math.min(1024,Math.floor(renderer.capabilities.maxTextureSize/2),Math.max(texWidth,texHeight));
  const main=new T.WebGLRenderTarget(tileSize*2,tileSize*2,{
    depthBuffer:false,minFilter:T.NearestFilter,magFilter:T.NearestFilter,
  });
  const resolved=new T.WebGLRenderTarget(tileSize,tileSize,{depthBuffer:false});
  const resolveGeometry=new T.PlaneGeometry(2,2);
  const resolveMaterial=new T.ShaderMaterial({
    depthTest:false,depthWrite:false,blending:T.NoBlending,
    uniforms:{source:{value:main.texture}},
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`
      uniform sampler2D source;
      vec3 linearRGB(vec3 s){ return mix(s/12.92,pow((s+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),s)); }
      vec3 srgb(vec3 x){ return mix(12.92*x,1.055*pow(x,vec3(1./2.4))-.055,step(vec3(.0031308),x)); }
      void main(){
        ivec2 origin=2*ivec2(gl_FragCoord.xy);
        vec3 color=vec3(0.0); float coverage=0.0;
        for(int y=0;y<2;++y) for(int x=0;x<2;++x){
          vec4 pixel=texelFetch(source,origin+ivec2(x,y),0);
          color+=linearRGB(pixel.rgb)*pixel.a;
          coverage+=pixel.a;
        }
        gl_FragColor=coverage>0.0?vec4(srgb(color/coverage),coverage*0.25):vec4(0.0);
      }`,
  });
  const resolveScene=new T.Scene();
  resolveScene.add(new T.Mesh(resolveGeometry,resolveMaterial));
  const resolveCamera=new T.Camera();
  const material=new T.ShaderMaterial({
    side:T.DoubleSide,depthTest:false,depthWrite:false,blending:T.NoBlending,
    uniforms:{...makeEffectUniforms(effects),uvTransform:{value:new T.Vector4()},studioProjector:{value:projection.view},
      studioDepth:{value:depth.texture},studioPhoto:{value:photo},studioCenter:{value:selection.point},
      studioFacing:{value:projection.normal},studioThickness:{value:projection.thickness/2},studioBias:{value:projection.bias}},
    vertexShader:projectionVaryings+'uniform vec4 uvTransform; void main(){ vec4 w=modelMatrix*vec4(position,1.); studioPosition=w.xyz; studioNormal=normalize(mat3(modelMatrix)*normal); studioProjected=studioProjector*w; gl_Position=vec4((uv*uvTransform.xy+uvTransform.zw)*2.-1.,0.,1.); }',
    fragmentShader:projectionUniforms+'void main(){ vec4 c=studioPhotoSample(); if(c.a<=0.0)discard; gl_FragColor=vec4(studioToSrgb(c.rgb),c.a); }',
  });
  const scene=new T.Scene();
  const mesh=new T.Mesh(selection.mesh.geometry,material);
  mesh.matrixAutoUpdate=false;mesh.matrix.copy(selection.mesh.matrixWorld);mesh.frustumCulled=false;
  scene.add(mesh);
  const previous=renderer.getRenderTarget(), color=renderer.getClearColor(new T.Color()), alpha=renderer.getClearAlpha(), auto=renderer.autoClear;
  try{
    renderer.autoClear=false;
    depth.render(projector);
    renderer.setClearColor(0,0);
    const rgba=new Uint8Array(texWidth*texHeight*4);
    const pixels=new Uint8Array(tileSize*tileSize*4);
    const tile=material.uniforms.uvTransform.value as T.Vector4;
    for(let ty=0;ty<texHeight;ty+=tileSize){
      for(let tx=0;tx<texWidth;tx+=tileSize){
        const columns=Math.min(tileSize,texWidth-tx), rows=Math.min(tileSize,texHeight-ty);
        tile.set(texWidth/tileSize,texHeight/tileSize,-tx/tileSize,-ty/tileSize);
        renderer.setRenderTarget(main);renderer.clear(true,false,false);renderer.render(scene,projector);
        renderer.setRenderTarget(resolved);renderer.render(resolveScene,resolveCamera);
        renderer.readRenderTargetPixels(resolved,0,0,columns,rows,pixels);
        for(let y=0;y<rows;y++){
          const start=y*columns*4;
          rgba.set(pixels.subarray(start,start+columns*4),((ty+y)*texWidth+tx)*4);
        }
      }
    }
    let x0=texWidth,y0=texHeight,x1=-1,y1=-1;
    for(let i=3;i<rgba.length;i+=4)if(rgba[i]){
      const p=i>>>2,x=p%texWidth,y=Math.floor(p/texWidth);
      x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
    }
    if(x1<0)throw new Error('No visible pixels landed on the cockpit texture. Try a flatter panel.');
    const w=x1-x0+1,h=y1-y0+1,patch=new Uint8Array(w*h*4);
    for(let y=0;y<h;y++){
      const p=((y+y0)*texWidth+x0)*4;
      patch.set(rgba.subarray(p,p+w*4),y*w*4);
    }
    restorePhotoAcutance(patch,w,h,effects.opacity);
    return {x:x0,y:y0,width:w,height:h,rgba:patch};
  }finally{
    renderer.setRenderTarget(previous);renderer.setClearColor(color,alpha);renderer.autoClear=auto;
    depth.dispose();main.dispose();resolved.dispose();resolveGeometry.dispose();resolveMaterial.dispose();material.dispose();
  }
}
