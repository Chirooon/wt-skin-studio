export function restorePhotoAcutance(rgba:Uint8Array,width:number,height:number,opacity:number):void{
  if(width<3||height<3||rgba.length!==width*height*4||opacity<=0)return;
  const stride=width*4;
  const minAlpha=Math.max(1,Math.round(opacity*255)-2);
  const above=rgba.slice(0,stride), center=rgba.slice(stride,2*stride), below=rgba.slice(2*stride,3*stride);
  for(let y=1;y<height-1;y++){
    for(let i=4;i<stride-4;i+=4){
      if(Math.min(center[i+3],center[i-1],center[i+7],above[i+3],below[i+3])<minAlpha)continue;
      const output=y*stride+i;
      for(let c=0;c<3;c++){
        const index=i+c;
        const current=center[index], left=center[index-4], right=center[index+4], top=above[index], bottom=below[index];
        const low=Math.min(current,left,right,top,bottom), high=Math.max(current,left,right,top,bottom);
        const delta=current-(left+right+top+bottom)/4;
        const adjustment=Math.min(12,Math.max(-12,delta*.48));
        if(Math.abs(delta)>3)rgba[output+c]=Math.round(Math.max(low,Math.min(high,current+adjustment)));
      }
    }
    if(y+2<height){
      above.set(center);center.set(below);
      below.set(rgba.subarray((y+2)*stride,(y+3)*stride));
    }
  }
}
