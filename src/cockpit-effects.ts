export const photoFrames=[
  {id:'none',label:'No frame',code:0},
  {id:'print',label:'Gallery print',code:1},
  {id:'metal',label:'Anodized metal',code:2},
  {id:'postcard',label:'Old postcard',code:3},
  {id:'film',label:'35 mm film',code:4},
] as const;
export type PhotoFrame=typeof photoFrames[number]['id'];
export type PhotoEffects = {opacity:number; vignette:number; feather:number; exposure:number; saturation?:number; frame?:PhotoFrame; scratches?:number; wear?:number};

export const effectUniforms = `
uniform float photoOpacity;
uniform float photoVignette;
uniform float photoFeather;
uniform float photoExposure;
uniform float photoSaturation;
uniform float photoFrame;
uniform float photoScratches;
uniform float photoWear;
vec3 studioToSrgb(vec3 rgb){return mix(12.92*rgb,1.055*pow(max(rgb,vec3(0.0)),vec3(1.0/2.4))-.055,step(vec3(.0031308),rgb));}
vec3 studioToLinear(vec3 rgb){return mix(rgb/12.92,pow((rgb+.055)/1.055,vec3(2.4)),step(vec3(.04045),rgb));}
vec3 studioGrade(vec3 linear, vec2 uv){
  vec3 rgb=clamp(linear*photoExposure,0.0,1.0);
  if(abs(photoSaturation-1.0)>0.001){
    vec3 srgb=studioToSrgb(rgb);
    float luma=dot(srgb,vec3(.2126,.7152,.0722));
    rgb=studioToLinear(clamp(mix(vec3(luma),srgb,photoSaturation),0.0,1.0));
  }
  float corners=smoothstep(0.35,1.38,length(abs(uv*2.0-1.0)));
  return rgb*(1.0-photoVignette*corners);
}
float studioRectEdge(vec2 uv,vec2 low,vec2 high){
  vec2 d=min(uv-low,high-uv);
  return min(d.x,d.y);
}
float studioRoundedEdge(vec2 uv, vec2 halfSize, float radius){
  vec2 q=abs(uv)-(halfSize-vec2(radius));
  return -(length(max(q,0.0))+min(max(q.x,q.y),0.0)-radius);
}
float studioCrease(float d,float halfWidth){
  float aa=max(fwidth(d),0.0004);
  return 1.0-smoothstep(halfWidth,halfWidth+aa,abs(d));
}
float studioHash(vec2 p){
  vec3 v=fract(vec3(p.xyx)*.1031);
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
float studioPaper(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.0-2.0*f);
  return mix(mix(studioHash(i),studioHash(i+vec2(1.0,0.0)),f.x),
             mix(studioHash(i+vec2(0.0,1.0)),studioHash(i+vec2(1.0,1.0)),f.x),f.y);
}
float studioScuff(vec2 uv,vec2 a,vec2 b,float width){
  vec2 delta=b-a;
  float t=clamp(dot(uv-a,delta)/dot(delta,delta),0.0,1.0);
  vec2 at=a+t*delta;
  float d=length(uv-at+vec2(0.0,.003*sin(t*12.0)));
  float aa=max(fwidth(d),.0004);
  float taper=(smoothstep(0.0,.13,t)*(1.0-smoothstep(.72,1.0,t)));
  return (1.0-smoothstep(width*.18,width+aa,d))*taper*min(1.0,width/(aa*.42));
}
vec3 studioFinish(vec3 rgb,vec2 uv,float edge){
  if(photoWear>0.001){
    float rubbed=1.0-smoothstep(.007,.15,edge);
    float paperPatch=studioPaper(uv*vec2(7.5,9.0));
    float specks=studioPaper(uv*vec2(53.0,61.0));
    float coat=photoWear*rubbed*smoothstep(.22,.80,paperPatch);
    rgb=mix(rgb,studioToLinear(vec3(.82,.75,.62)),coat*.22);
    rgb*=1.0-photoWear*smoothstep(.72,.99,specks)*(.022+.065*rubbed);
  }
  if(photoScratches>0.001){
    float line=studioScuff(uv,vec2(.055,.60),vec2(.26,.65),.0026)*.88;
    line+=studioScuff(uv,vec2(.606,.12),vec2(.85,.21),.0014)*.68;
    line+=studioScuff(uv,vec2(.82,.69),vec2(.935,.87),.0021)*.84;
    line+=studioScuff(uv,vec2(.75,.72),vec2(.836,.84),.0011)*.60;
    line+=studioScuff(uv,vec2(.19,.095),vec2(.227,.164),.00135)*.54;
    float abrasion=clamp(line,0.0,1.0)*photoScratches;
    rgb=mix(rgb,studioToLinear(vec3(.91,.891,.825)),abrasion*.55);
  }
  return rgb;
}
vec3 studioFrameFinish(vec3 rgb,vec2 uv,float outer,float inner,float border,bool dark){
  if(photoWear<=.001&&photoScratches<=.001)return rgb;
  vec2 sides=min(uv,1.0-uv);
  vec2 rail=sides.x<sides.y?vec2(uv.y,sides.x):vec2(uv.x,sides.y);
  float chipNoise=studioPaper(uv*vec2(61.0,49.0));
  float patches=studioPaper(vec2(rail.x*19.0,rail.y*103.0));
  if(photoWear>.001){
    float edge=max(0.0,min(outer,abs(inner)));
    float strip=1.0-smoothstep(.001,min(.038,border*.86),edge);
    float chips=smoothstep(.39,.73,patches*.72+chipNoise*.28);
    float rubbed=photoWear*strip*(.13+.87*chips);
    vec3 exposed=studioToLinear(dark?vec3(.62,.60,.55):vec3(.54,.44,.32));
    rgb=mix(rgb,exposed,rubbed*(dark?.61:.56));
    rgb*=1.0-photoWear*smoothstep(.54,.92,chipNoise)*(.035+.12*strip);
  }
  if(photoScratches>.001){
    float line=studioScuff(rail,vec2(.17,border*.10),vec2(.34,border*.83),.0025);
    line+=studioScuff(rail,vec2(.57,border*.84),vec2(.74,border*.17),.0017)*.78;
    line+=studioScuff(rail,vec2(.755,border*.32),vec2(.83,border*.58),.0015)*.62;
    vec3 cut=studioToLinear(dark?vec3(.76,.74,.69):vec3(.45,.37,.31));
    rgb=mix(rgb,cut,clamp(line,0.0,1.0)*photoScratches*.78);
  }
  return rgb;
}
vec4 applyPhotoEffects(sampler2D source,vec2 uv) {
  float edge=studioRectEdge(uv,vec2(0.0),vec2(1.0));
  float aa=max(fwidth(edge)*.55,.00005);
  float fade=smoothstep(-aa,max(aa,photoFeather),edge);
  if(photoFrame<.5){
    vec4 photo=texture2D(source,clamp(uv,0.0,1.0));
    return vec4(studioFinish(studioGrade(photo.rgb,uv),uv,edge),photo.a*photoOpacity*fade);
  }
  bool metal=photoFrame>1.5&&photoFrame<2.5;
  bool postcard=photoFrame>2.5&&photoFrame<3.5;
  bool film=photoFrame>3.5;
  float border=metal?.096:(postcard?.086:(film?.135:.034));
  vec2 low=vec2(border);
  vec2 high=vec2(1.0-border);
  vec2 photoUv=(uv-low)/(high-low);
  vec4 photo=texture2D(source,clamp(photoUv,0.0,1.0));
  float inner=metal?studioRoundedEdge(uv-.5,vec2(.5-border),.018):studioRectEdge(uv,low,high);
  float innerAA=max(fwidth(inner)*.60,.00005);
  float ink=smoothstep(-innerAA,innerAA,inner)*photo.a;
  float rim=studioRoundedEdge(uv-.5,vec2(.498),metal?.044:(film?.011:.008));
  float rimAA=max(fwidth(rim)*.55,.00005);
  fade=smoothstep(-rimAA,max(rimAA,photoFeather),rim);
  vec3 paperSrgb=film?vec3(.12,.106,.083):(metal?vec3(.185,.199,.208):
                   (postcard?vec3(.897,.828,.689):vec3(.965,.972,.978)));
  float gate=1.0;
  float frameEdge=rim;
  if(film){
    float rail=abs(abs(uv.x-.5)-.442);
    float hole=studioRoundedEdge(vec2(rail,fract(uv.y*6.0+.5)/6.0-.08333),vec2(.025,.038),.008);
    float holeAA=max(fwidth(rail)*.55,.001);
    gate=1.0-smoothstep(-holeAA,holeAA,hole);
    frameEdge=min(frameEdge,abs(hole));
    paperSrgb+=vec3(.12,.081,.034)*studioCrease(rail-.043,.0017);
  }
  if(metal){
    float bevel=studioCrease(rim-.014,.006);
    float shelf=studioCrease(inner+.014,.008);
    float direction=mix(.46,1.0,uv.y*.7+(1.0-uv.x)*.3);
    float grain=studioPaper(uv*vec2(7.0,520.0))-.5;
    float grainFade=1.0-smoothstep(.001,.006,max(length(dFdx(uv)),length(dFdy(uv))));
    paperSrgb+=vec3(.19,.21,.23)*bevel*direction+grain*.052*grainFade;
    paperSrgb-=vec3(.123,.130,.136)*shelf;
    vec2 fastener=min(uv,1.0-uv)-vec2(.051);
    float screw=length(fastener);
    float screwAA=max(fwidth(screw)*.55,.00015);
    float recess=1.0-smoothstep(.017-screwAA,.017+screwAA,screw);
    float head=1.0-smoothstep(.011-screwAA,.011+screwAA,screw);
    float slit=studioCrease((fastener.x-fastener.y)*.707,.0016)*head;
    paperSrgb=mix(paperSrgb,vec3(.067,.073,.079),recess*.92);
    paperSrgb=mix(paperSrgb,vec3(.39,.42,.43)*(1.0-slit*.65),head);
  }
  if(!film&&!metal&&!postcard){
    paperSrgb-=vec3(.071,.058,.044)*studioCrease(inner+.0017,.0008);
  }
  vec3 base=studioToLinear(clamp(paperSrgb,0.0,1.0));
  if(postcard){
    vec2 inset=min(uv,1.0-uv);
    float wavelength=max(length(dFdx(uv)),length(dFdy(uv)));
    float torn=(studioPaper(uv*vec2(24.0,31.0))-.5)*.021+
      (studioPaper(uv*89.0)-.5)*.007*(1.0-smoothstep(.002,.016,wavelength));
    float clipped=min(inset.x,inset.y)+torn-.008;
    float corner=min(inset.x+inset.y-.041,1.52-uv.x-uv.y+uv.x*.5);
    clipped=min(clipped,corner*.707);
    float cutAA=max(fwidth(clipped)*.58,.00006);
    fade=smoothstep(-cutAA,max(cutAA,photoFeather),clipped);
    float fold=uv.x+uv.y*.42-.66+sin(uv.y*5.0)*.009;
    float foldArea=smoothstep(.085,.20,uv.y)*(1.0-smoothstep(.78,.97,uv.y));
    float cornerFold=uv.x+uv.y-1.75;
    float cornerArea=smoothstep(.66,.93,uv.x)*smoothstep(.72,.93,uv.y);
    float crease=studioCrease(fold,.0024)*foldArea+studioCrease(cornerFold,.0030)*cornerArea;
    float shade=studioCrease(fold-.008,.0050)*foldArea+studioCrease(cornerFold-.010,.007)*cornerArea;
    float blotch=studioPaper(uv*vec2(9.0,11.0));
    float warmth=mix(.022,.31,1.0-smoothstep(.006,.078,clipped))*(.48+.65*blotch);
    frameEdge=clipped;
    base=mix(base,studioToLinear(vec3(.60,.38,.20)),warmth);
    base=studioFrameFinish(base,uv,frameEdge,inner,border,false);
    vec3 rgb=mix(base,studioFinish(studioGrade(photo.rgb,photoUv),uv,edge),ink);
    rgb=clamp(rgb*(1.0-clamp(shade,0.0,1.0)*.22)+crease*.09,0.0,1.0);
    return vec4(rgb,photoOpacity*fade*gate);
  }
  base=studioFrameFinish(base,uv,frameEdge,inner,border,metal||film);
  vec3 rgb=mix(base,studioFinish(studioGrade(photo.rgb,photoUv),uv,edge),ink);
  return vec4(rgb,photoOpacity*fade*gate);
}
`;
export function makeEffectUniforms(effects:PhotoEffects) {
  return {photoOpacity:{value:effects.opacity}, photoVignette:{value:effects.vignette},
    photoFeather:{value:effects.feather}, photoExposure:{value:2 ** effects.exposure},
    photoSaturation:{value:effects.saturation??1},
    photoFrame:{value:photoFrames.find(frame=>frame.id===effects.frame)?.code??0},
    photoScratches:{value:effects.scratches??0},photoWear:{value:effects.wear??0}};
}
