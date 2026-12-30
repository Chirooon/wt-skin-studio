const key='studio-welcome-2027';

export function shouldCelebrate(date:Date,seen:boolean){
  return !seen&&date.getFullYear()===2027;
}

function fireworks(canvas:HTMLCanvasElement){
  const ctx=canvas.getContext('2d');
  if(!ctx||matchMedia('(prefers-reduced-motion: reduce)').matches)return ()=>{};
  const colors=['#e9e4d8','#f7f3e8','#bcc0b6','#dfdbd1','#92968d'];
  const bursts=[
    [.16,.31,0,0],[.82,.22,360,2],[.07,.75,1000,3],[.91,.68,1460,0],
    [.34,.06,2050,1],[.7,.8,2530,4],[.18,.49,3250,2],[.84,.4,3830,1],
  ];
  const started=performance.now();
  let frame=0;
  const paint=(now:number)=>{
    const time=now-started;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    ctx.clearRect(0,0,w,h);
    for(const [x,y,delay,color] of bursts){
      const t=(time-delay)/1750;
      if(t<0||t>=1)continue;
      ctx.strokeStyle=colors[color];
      ctx.globalAlpha=(1-t)**1.5;
      for(let i=0;i<94;i++){
        const angle=i*2.39996;
        const radius=Math.min(w,h)*(.12+.18*((i*17)%47)/47);
        const dx=radius*Math.cos(angle),dy=radius*Math.sin(angle);
        const distance=1-(1-t)**3;
        const tail=Math.max(0,distance-.09*(1-t));
        const cy=y*h+t*t*74;
        ctx.beginPath();
        ctx.moveTo(x*w+dx*tail,cy+dy*tail);
        ctx.lineTo(x*w+dx*distance,cy+dy*distance+1);
        ctx.stroke();
      }
    }
    if(time<5700)frame=requestAnimationFrame(paint);
  }
  frame=requestAnimationFrame(paint);
  return ()=>cancelAnimationFrame(frame);
}

export function setupNewYear(){
  const dialog=document.querySelector<HTMLDialogElement>('#new-year')!;
  const preview=document.getElementById('new-year-preview')!;
  function show(after?:()=>void){
    if(dialog.open)return false;
    dialog.showModal();
    const stop=fireworks(dialog.querySelector('canvas')!);
    dialog.onclose=()=>{stop();after?.();};
    return true;
  }
  preview.onclick=()=>show();
  return {
    maybeShow(after:()=>void){
      try{
        if(!shouldCelebrate(new Date(),localStorage.getItem(key)==='shown'))return false;
      }catch{return false;}
      if(!show(after))return false;
      try{localStorage.setItem(key,'shown');}catch{/* Storage is optional. */}
      return true;
    },
  };
}
