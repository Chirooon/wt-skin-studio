export type PhotoEffects = {opacity:number; vignette:number; feather:number; exposure:number; saturation?:number};

export const effectUniforms = `
uniform float photoOpacity;
uniform float photoVignette;
uniform float photoFeather;
uniform float photoExposure;
uniform float photoSaturation;
vec3 studioToSrgb(vec3 rgb){return mix(12.92*rgb,1.055*pow(max(rgb,vec3(0.0)),vec3(1.0/2.4))-.055,step(vec3(.0031308),rgb));}
vec3 studioToLinear(vec3 rgb){return mix(rgb/12.92,pow((rgb+.055)/1.055,vec3(2.4)),step(vec3(.04045),rgb));}
vec4 applyPhotoEffects(vec4 color, vec2 uv) {
  vec2 centered = abs(uv * 2.0 - 1.0);
  float edge = 0.5 * (1.0 - max(centered.x, centered.y));
  float aa = max(fwidth(edge) * 0.55, 0.00005);
  float fade = smoothstep(-aa, max(aa, photoFeather), edge);
  float corners = smoothstep(0.35, 1.38, length(centered));
  vec3 rgb=clamp(color.rgb*photoExposure,0.0,1.0);
  if(abs(photoSaturation-1.0)>0.001){
    vec3 srgb=studioToSrgb(rgb);
    float luma=dot(srgb,vec3(.2126,.7152,.0722));
    rgb=studioToLinear(clamp(mix(vec3(luma),srgb,photoSaturation),0.0,1.0));
  }
  return vec4(rgb*(1.0-photoVignette*corners),color.a*photoOpacity*fade);
}
`;
export function makeEffectUniforms(effects:PhotoEffects) {
  return {photoOpacity:{value:effects.opacity}, photoVignette:{value:effects.vignette},
    photoFeather:{value:effects.feather}, photoExposure:{value:2 ** effects.exposure}, photoSaturation:{value:effects.saturation??1}};
}
