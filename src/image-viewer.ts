type Size = {width:number;height:number};
type Point = {x:number;y:number};
type View = Point & {zoom:number;turn:number};
const center:Point = {x:0,y:0};
export const initialImageView = ():View => ({...center, zoom:1, turn:0});

const clamp = (value:number,min:number,max:number) => Math.min(max,Math.max(min,value));

export function imageFit(frame:Size, art:Size, turn:number):Size {
  const sideways = turn%2!==0;
  const scale = Math.min(1,frame.width/(sideways?art.height:art.width),frame.height/(sideways?art.width:art.height));
  return {width:art.width*scale,height:art.height*scale};
}

export function constrainImage(view:View,frame:Size,fit:Size):View {
  const sideways = view.turn%2!==0;
  const x = Math.max(0,((sideways?fit.height:fit.width)*view.zoom-frame.width)/2);
  const y = Math.max(0,((sideways?fit.width:fit.height)*view.zoom-frame.height)/2);
  return {...view,x:clamp(view.x,-x,x),y:clamp(view.y,-y,y)};
}

export function zoomImage(view:View,requested:number,anchor:Point=center):View {
  const zoom = clamp(requested,1,6);
  if(zoom===1)return {...view,...center,zoom};
  const ratio = zoom/view.zoom;
  return {...view,zoom,x:anchor.x+(view.x-anchor.x)*ratio,y:anchor.y+(view.y-anchor.y)*ratio};
}

export function setupImageViewer(dialog:HTMLDialogElement, viewport:HTMLElement, art:HTMLImageElement, rotate:HTMLButtonElement, reset:HTMLButtonElement){
  let view = initialImageView();
  let drag:{id:number;start:Point;origin:Point}|undefined;
  const frameSize = () => ({width:viewport.clientWidth,height:viewport.clientHeight});
  function render(){
    const frame = frameSize();
    const size = {width:art.naturalWidth,height:art.naturalHeight};
    const ready = Boolean(frame.width&&frame.height&&size.width&&size.height);
    rotate.disabled=!ready;
    reset.disabled=!ready||view.zoom===1;
    reset.textContent=Math.round(view.zoom*100)+'%';
    viewport.classList.toggle('is-zoomed',ready&&view.zoom>1);
    if(!ready)return;
    const fit=imageFit(frame,size,view.turn);
    view=constrainImage(view,frame,fit);
    art.style.width=fit.width+'px';
    art.style.height=fit.height+'px';
    art.style.transform=`translate(calc(-50% + ${view.x}px), calc(-50% + ${view.y}px)) rotate(${(view.turn%4)*90}deg) scale(${view.zoom})`;
  }
  function stopDrag(id?:number){
    if(!drag||(id!==undefined&&drag.id!==id))return;
    const pointer=drag.id;
    drag=undefined;
    if(viewport.hasPointerCapture(pointer))viewport.releasePointerCapture(pointer);
    viewport.classList.remove('is-dragging');
  }
  function resetView(){
    stopDrag();
    view=initialImageView();
    art.removeAttribute('style');
    render();
  }
  art.addEventListener('load',resetView);
  art.addEventListener('error',resetView);
  dialog.addEventListener('close',()=>{if(!dialog.open)resetView();});
  new ResizeObserver(render).observe(viewport);
  rotate.onclick=()=>{
    stopDrag();
    view={...view,...center,turn:view.turn+1};
    render();
  };
  reset.onclick=()=>{
    stopDrag();
    view={...view,...center,zoom:1};
    render();
  };
  viewport.addEventListener('wheel',event=>{
    if(!dialog.open||!art.naturalWidth||event.ctrlKey||!event.deltaY)return;
    event.preventDefault();
    stopDrag();
    const box=viewport.getBoundingClientRect();
    const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?box.height:1);
    const anchor={
      x:(event.clientX-box.left)*viewport.clientWidth/box.width-viewport.clientWidth/2,
      y:(event.clientY-box.top)*viewport.clientHeight/box.height-viewport.clientHeight/2,
    };
    view=zoomImage(view,view.zoom*Math.exp(-clamp(delta,-200,200)*.002),anchor);
    render();
  },{passive:false});
  viewport.addEventListener('dblclick',event=>{
    if(!art.naturalWidth)return;
    const box=viewport.getBoundingClientRect();
    stopDrag();
    view=zoomImage(view,view.zoom>1?1:2,{x:event.clientX-box.left-box.width/2,y:event.clientY-box.top-box.height/2});
    render();
  });
  viewport.addEventListener('pointerdown',event=>{
    if(!event.isPrimary||event.button!==0||view.zoom===1)return;
    drag={id:event.pointerId,start:{x:event.clientX,y:event.clientY},origin:{x:view.x,y:view.y}};
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('is-dragging');
    event.preventDefault();
  });
  viewport.addEventListener('pointermove',event=>{
    if(drag?.id!==event.pointerId)return;
    view={...view,x:drag.origin.x+event.clientX-drag.start.x,y:drag.origin.y+event.clientY-drag.start.y};
    render();
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture'] as const) {
    viewport.addEventListener(name,event=>stopDrag(event.pointerId));
  }
  dialog.addEventListener('keydown',event=>{
    if(!art.naturalWidth||event.ctrlKey||event.metaKey||!['+','=','-','0'].includes(event.key))return;
    event.preventDefault();
    stopDrag();
    view=zoomImage(view,event.key==='0'?1:view.zoom*(event.key==='-'?1/1.2:1.2));
    render();
  });
  render();
}
