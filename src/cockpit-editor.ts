import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {DecalGeometry} from 'three/addons/geometries/DecalGeometry.js';
import {Channel,invoke} from '@tauri-apps/api/core';
import './cockpit-editor.css';
import {bakePatch,photoAtlasSize} from './cockpit-bake';
import {playSound} from './sound';
import {captureCockpitPreview,storeCockpitLargePreview,storeCockpitPreview,storeUploadedCockpitPreview} from './cockpit-thumbnails';
import {createPhotoPreview} from './cockpit-photo-preview';
import {photoFrames,type PhotoFrame} from './cockpit-effects';
import {openSkinFolder,openSkinFolderIfEnabled} from './skin-folder-preference';

type Surface = T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
type Placement = {mesh: Surface; point: T.Vector3; normal: T.Vector3};
const isSurface = (mesh:T.Object3D):mesh is Surface =>
  mesh instanceof T.Mesh && mesh.material instanceof T.MeshStandardMaterial &&
  typeof mesh.material.userData.cockpitTexture === 'string' && !!mesh.geometry.getAttribute('uv');

const ranges = [
  {id:'size', label:'Width', min:0, max:1000, value:606, step:1},
  {id:'rotate', label:'Rotation', min:-180, max:180, value:0, step:1},
  {id:'opacity', label:'Opacity', min:0, max:100, value:100, step:1},
  {id:'vignette', label:'Vignette', min:0, max:100, value:0, step:1},
  {id:'feather', label:'Soft edges', min:0, max:25, value:0, step:1},
  {id:'exposure', label:'Exposure', min:-2, max:2, value:0, step:0.1},
  {id:'saturation', label:'Saturation', min:0, max:175, value:100, step:1},
  {id:'scratches', label:'Scratches', min:0, max:100, value:0, step:1},
  {id:'wear', label:'Wear', min:0, max:100, value:0, step:1},
] as const;
type RangeId=typeof ranges[number]['id'];
const rangeMarkup=(...ids:RangeId[])=>ids.map(id=>{
  const {label,min,max,value,step}=ranges.find(range=>range.id===id)!;
  return `<label class="ce-range"><span>${label}<output aria-hidden="true"></output></span><input aria-label="${label}" type="range" min="${min}" max="${max}" value="${value}" step="${step}" data-ce="${id}" disabled></label>`;
}).join('');
const adjustmentMarkup=`
  <fieldset class="ce-control-group">
    <legend>Position</legend>
    ${rangeMarkup('size','rotate')}
  </fieldset>
  <fieldset class="ce-control-group">
    <legend>Image</legend>
    ${rangeMarkup('exposure','saturation')}
    <label class="ce-frame-select"><span>Frame</span><select data-ce="frame" aria-label="Photo frame" disabled>${photoFrames.map(f=>'<option value="'+f.id+'">'+f.label+'</option>').join('')}</select></label>
  </fieldset>
  <details class="ce-advanced">
    <summary>Advanced</summary>
    <div class="ce-advanced-sliders">${rangeMarkup('opacity','vignette','feather','scratches','wear')}</div>
  </details>`;
const decalWidth=(value:number)=>0.003*Math.pow(1000,value/1000);
const formatWidth=(w:number)=>w<0.01?(w*1000).toFixed(1)+' mm':w<1?(w*100).toFixed(1)+' cm':w.toFixed(2)+' m';
const markup = '<header class="ce-head"><h2 id="ce-title"><span class="wt-name"></span> cockpit</h2><button type="button" data-ce="close" class="ghost close" aria-label="Close cockpit editor" title="Close"><svg class="icon" aria-hidden="true"><use href="#icon-close"></use></svg></button></header>'+
 '<div class="ce-layout"><div class="ce-stage" tabindex="0" aria-label="Interactive cockpit preview"><div class="ce-message" role="status"></div><div class="toast ce-save-card" hidden><div class="ce-save-copy" role="status"><b>Cockpit skin saved</b><small></small></div><button type="button" class="ghost ce-open-skin">Open skin folder</button></div><div class="ce-loading"><div class="ce-load-track" role="progressbar" aria-label="Cockpit loading progress" aria-valuemin="0" aria-valuemax="4" aria-valuenow="0"><i></i></div><span class="ce-load-phase" role="status"></span></div><div class="ce-view-tools" role="group" aria-label="View controls" hidden><button type="button" class="ghost" data-ce="reset" aria-label="Reset view" title="Reset view"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-refresh"></use></svg></button><button type="button" class="ghost" data-ce="turn" aria-label="Turn view" title="Turn view"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-arrowRight"></use></svg></button><button type="button" class="ghost" data-ce="snapshot" aria-label="Save preview PNG" title="Save preview PNG"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-image"></use></svg></button></div><div class="ce-hint" hidden></div></div>'+
 '<aside class="ce-tools"><h3>Photo</h3><input type="file" hidden accept="image/png,image/jpeg,image/webp,image/avif"><button type="button" class="ce-upload" data-ce="upload" aria-label="Choose a photo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="m3 16 5-5 4 4 3-3 6 6"/><circle cx="16" cy="8" r="1"/></svg><span><strong>Choose photo</strong><small>PNG, JPG, WebP or AVIF</small></span></button>'+
 '<div class="ce-tools-row"><button type="button" class="ghost" data-ce="place" disabled>Place photo</button></div>'+
 '<div class="ce-adjust"><div class="ce-adjust-heading"><h4>Adjust photo</h4><button type="button" class="ghost ce-text-btn" data-ce="reset-photo" aria-label="Reset photo adjustments" disabled>Reset</button></div>'+adjustmentMarkup+'</div>'+

 '<button type="button" data-ce="remove" class="ghost" disabled>Remove photo</button>'+
 '<button type="button" class="primary" data-ce="save" disabled>Save cockpit skin</button><div class="ce-caption" role="status">The preview uses cockpit lighting. In-game lighting and PostFX can still change how the photo looks.</div></aside></div>';
let current: HTMLDialogElement|null = null;
let requestNumber = 0;

export type CockpitBaseSkin={folder:string;name:string;overrides:boolean;onSaved?:()=>void};
export async function showCockpitEditor(slug:string, title:string, baseSkin?:CockpitBaseSkin, onIssue:(detail:string)=>void=()=>{}) {
  current?.close();
  const dialog=document.createElement('dialog');
  dialog.className='cockpit-editor';
  dialog.setAttribute('aria-labelledby','ce-title');
  dialog.innerHTML=markup;
  dialog.querySelector('.wt-name')!.textContent=title;
  const get=<A extends HTMLElement=HTMLElement>(s:string)=>dialog.querySelector<A>(s)!;
  const stage=get('.ce-stage'), status=get('.ce-message'), hint=get('.ce-hint'), viewTools=get('.ce-view-tools');
  const saveCard=get('.ce-save-card'), openSaved=get<HTMLButtonElement>('.ce-open-skin');
  function showSavedSkin(result:{name:string;width:number;height:number}){
    feedback('');
    saveCard.querySelector('small')!.textContent=result.name+' · '+result.width+' × '+result.height+' DDS';
    saveCard.hidden=false;
    openSaved.onclick=()=>void openSkinFolder(result.name,'live').catch(error=>{
      report(error,'Could not show saved cockpit skin');
      feedback('The skin is saved, but its folder could not be opened.','error');
      saveCard.hidden=true;
    });
  }
  function feedback(value:string,kind:'info'|'error'|'ok'='info'){
    status.dataset.kind=kind;
    status.textContent=value;
  }
  function report(error:unknown,detail:string){
    onIssue(detail+': '+(error instanceof Error?error.message:String(error)));
  }
  const input=get<HTMLInputElement>('input[type=file]');
  const sliders=Object.fromEntries(ranges.map(({id})=>[id,get<HTMLInputElement>('[data-ce='+id+']')])) as Record<RangeId,HTMLInputElement>;
  const upload=get<HTMLButtonElement>('[data-ce=upload]'), resetPhoto=get<HTMLButtonElement>('[data-ce=reset-photo]');
  const frameStyle=get<HTMLSelectElement>('[data-ce=frame]');
  const size=()=>decalWidth(sliders.size.valueAsNumber), rotate=()=>sliders.rotate.valueAsNumber*Math.PI/180;
  const effects=()=>({opacity:sliders.opacity.valueAsNumber/100,vignette:sliders.vignette.valueAsNumber/100,
    feather:sliders.feather.valueAsNumber/100,exposure:sliders.exposure.valueAsNumber,saturation:sliders.saturation.valueAsNumber/100,frame:frameStyle.value as PhotoFrame,
    scratches:sliders.scratches.valueAsNumber/100,wear:sliders.wear.valueAsNumber/100});
  function updateSliders(){
    for(const {id,min,max} of ranges){
      const el=sliders[id], val=el.valueAsNumber;
      const label=id==='size'?formatWidth(size()):id==='rotate'?val+'°':id==='exposure'?(val>0?'+':'')+val.toFixed(1)+' EV':val+'%';
      el.setAttribute('aria-valuetext',label);
      el.style.setProperty('--ce-progress',((val-min)/(max-min)*100)+'%');
      el.parentElement!.querySelector('output')!.textContent=label;
    }
  }
  updateSliders();
  function enableSliders(enabled:boolean){
    for(const {id} of ranges)sliders[id].disabled=!enabled;
    resetPhoto.disabled=!enabled;frameStyle.disabled=!enabled;
  }
  const place=get<HTMLButtonElement>('[data-ce=place]'), remove=get<HTMLButtonElement>('[data-ce=remove]');
  const save=get<HTMLButtonElement>('[data-ce=save]');
  const caption=get('.ce-caption');
  if(baseSkin){
    save.textContent='Save combined skin';
    caption.textContent='Saves a new copy of '+baseSkin.name+'.';
  }
  const close=()=>dialog.close();
  get<HTMLButtonElement>('[data-ce=close]').onclick=close;
  document.body.append(dialog);
  current=dialog;
  dialog.showModal();
  const loading=get('.ce-loading'), phase=get('.ce-load-phase'), progress=get('.ce-load-track');
  const phases=['Finding game files','Reading cockpit files','Opening the preview','Ready'];
  let loadStep=0;
  function setLoad(step:number){
    if(stopped||step<=loadStep||step>phases.length)return;
    loadStep=step;
    progress.setAttribute('aria-valuenow',String(step));
    progress.setAttribute('aria-valuetext',phases[step-1]);
    progress.style.setProperty('--ce-load-width', [0,18,53,81,100][step]+'%');
    phase.textContent=phases[step-1];
  }
  let renderer:T.WebGLRenderer|undefined, controls:OrbitControls|undefined;
  let scene:T.Scene|undefined, root:T.Group|undefined, camera:T.PerspectiveCamera|undefined;
  let observer:ResizeObserver|undefined, frame=0, stopped=false;
  let syncRendering=()=>{};
  let photo:T.Texture|undefined, bitmap:ImageBitmap|undefined;
  const retiredMaps=new Set<T.Texture>();
  let decal:T.Mesh<DecalGeometry,T.MeshBasicMaterial>|undefined;
  let photoPreview:ReturnType<typeof createPhotoPreview>|undefined;
  let selection:Placement|undefined, placing=false, dragging=false;
  let aspect=1, ready=false, photoVersion=0, saving=false;
  let reset:()=>void=()=>{};
  setLoad(1);
  const clearDecal=(resetPreview=true)=>{
    if(resetPreview)photoPreview?.clear();
    if(!decal) return;
    scene?.remove(decal);
    decal.geometry.dispose();
    decal.material.dispose();
    decal=undefined;
  };
  const dispose=(group:T.Object3D)=>{
    const textures=new Set<T.Texture>(retiredMaps);retiredMaps.clear();
    const materials=new Set<T.Material>();
    group.traverse(o=>{
      if(!(o instanceof T.Mesh))return;
      o.geometry.dispose();
      const m=Array.isArray(o.material)?o.material:[o.material];
      m.forEach(a=>{materials.add(a); for(const v of Object.values(a))if(v instanceof T.Texture) textures.add(v);});
    });
    textures.forEach(t=>{const img=t.image; t.dispose(); if(img instanceof ImageBitmap)img.close();});
    materials.forEach(m=>m.dispose());
  };
  dialog.addEventListener('close',()=>{
    stopped=true;
    cancelAnimationFrame(frame);
    window.removeEventListener('studio-match-mode',syncRendering);
    observer?.disconnect();
    controls?.dispose();
    clearDecal();
    photoPreview?.dispose();
    if(root)dispose(root);
    photo?.dispose();
    bitmap?.close();
    renderer?.dispose();
    renderer?.forceContextLoss();
    dialog.remove();
    if(current===dialog)current=null;
  },{once:true});
  const getHint=()=>{
    hint.textContent=placing?'Click the panel where you want the photo':
      selection?'Drag photo to move · drag elsewhere to orbit · scroll to zoom':'Drag to orbit · scroll to zoom';
    hint.hidden=!ready;
    stage.classList.toggle('ce-placing',placing);
  };
  function redraw(){
    clearDecal(false);save.disabled=true;
    if(!selection||!photo||!scene){photoPreview?.clear();return;}
    const {mesh,point,normal}=selection;
    const orient = new T.Quaternion().setFromUnitVectors(new T.Vector3(0,0,1),normal);
    orient.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),rotate()));
    const width=size(), height=width/aspect;
    const patch=new DecalGeometry(mesh,point,new T.Euler().setFromQuaternion(orient),
      new T.Vector3(width,height,Math.min(0.028,Math.max(0.008,width*0.16))));
    if(!patch.getAttribute('position').count){patch.dispose();photoPreview?.clear();return;}
    const fx=effects();
    decal=new T.Mesh(patch,new T.MeshBasicMaterial());
    decal.visible=false;
    scene.add(decal);
    photoPreview?.set(selection,photo,rotate(),width,height,fx);
    save.disabled=saving||fx.opacity===0;
  }
  async function loadPhoto(file:File){
    saveCard.hidden=true;
    const ver=++photoVersion;
    if(file.size>64*1024*1024){status.textContent='Choose a photo under 64 MB.'; return;}
    try{
      const px=await createImageBitmap(file,{imageOrientation:'flipY',premultiplyAlpha:'none',colorSpaceConversion:'default'});
      if(stopped||ver!==photoVersion){px.close();return;}
      const gpuLimit=Math.min(8192,renderer?.capabilities.maxTextureSize??8192);
      if(px.width>gpuLimit||px.height>gpuLimit){px.close();throw new Error('Choose a photo up to '+gpuLimit+' pixels per side.');}
      const next=new T.Texture(px);
      next.colorSpace=T.SRGBColorSpace;
      next.minFilter=T.LinearMipmapLinearFilter;next.magFilter=T.LinearFilter;
      next.anisotropy=renderer?.capabilities.getMaxAnisotropy()??1;
      next.needsUpdate=true;
      photo?.dispose();bitmap?.close();photo=next;bitmap=px;aspect=px.width/px.height;
      status.textContent=ready?'':'Opening the cockpit…';
      upload.querySelector('strong')!.textContent=file.name;
      upload.querySelector('small')!.textContent=px.width+' × '+px.height+' · Click to replace';
      upload.title=file.name;
      place.disabled=!ready;
      if(selection)redraw();else{placing=ready;getHint();}
    }catch(e){if(!stopped&&ver===photoVersion)status.textContent=e instanceof Error?e.message:'That image could not be opened.';}
  }
  upload.onclick=()=>input.click();
  input.onchange=()=>{const file=input.files?.[0];input.value='';if(file)void loadPhoto(file);};
  for(const {id} of ranges)sliders[id].oninput=()=>{updateSliders();redraw();};
  frameStyle.onchange=()=>redraw();
  resetPhoto.onclick=()=>{
    frameStyle.value='none';
    for(const {id,value} of ranges)sliders[id].value=String(value);
    updateSliders();redraw();
  };
  place.onclick=()=>{saveCard.hidden=true;placing=true;getHint();};
  remove.onclick=()=>{saveCard.hidden=true;save.disabled=true;selection=undefined;placing=false;clearDecal();enableSliders(false);remove.disabled=true;getHint();};
  get<HTMLButtonElement>('[data-ce=reset]').onclick=()=>reset();
  try{
    const onProgress=new Channel<number>(step=>setLoad(step));
    const received = await invoke<ArrayBuffer|number[]>('open_cockpit_preview',{id:'cockpit-'+Date.now()+'-'+(++requestNumber),slug,onProgress});
    setLoad(3);
    if(stopped)return;
    const buffer=received instanceof ArrayBuffer?received:new Uint8Array(received).buffer;
    const gltf=await new GLTFLoader().parseAsync(buffer,'');
    if(stopped){dispose(gltf.scene);return;}
    root=gltf.scene;
    root.updateMatrixWorld(true);
    const wholeAircraft=new T.Box3().setFromObject(root).getCenter(new T.Vector3());
    const surfaces:Surface[]=[];
    const blockers:T.Mesh[]=[];
    const gauges:T.Vector3[]=[];
    root.traverse(o=>{
      if(!(o instanceof T.Mesh))return;
      const material=o.material;
      if(!(material instanceof T.MeshStandardMaterial) || !material.map){o.visible=false;return;}
      if(isSurface(o))surfaces.push(o);
      if(/_gauge_/.test(material.userData.stockSource??''))gauges.push(new T.Box3().setFromObject(o).getCenter(new T.Vector3()));
      if(!material.transparent)blockers.push(o);
    });
    if(!surfaces.length)throw new Error('No editable stock cockpit surface was matched.');
    if(baseSkin?.overrides){
      phase.textContent='Reading the selected cockpit texture';
      const materials=[...new Set(surfaces.map(surface=>surface.material))];
      const assets=new Map<string,T.MeshStandardMaterial[]>();
      for(const mat of materials){
        const id=String(mat.userData.cockpitTexture);
        const group=assets.get(id)??[];group.push(mat);assets.set(id,group);
      }
      let loadedOverrides=0;
      for(const [asset,mats] of assets){
        const received=await invoke<ArrayBuffer|number[]>('read_skin_cockpit_texture',{folder:baseSkin.folder,slug,asset});
        if(stopped)return;
        const buffer=received instanceof ArrayBuffer?received:new Uint8Array(received).buffer;
        if(!buffer.byteLength)continue;
        const bmp=await createImageBitmap(new Blob([buffer],{type:'image/png'}),{
          imageOrientation:'from-image',premultiplyAlpha:'none',colorSpaceConversion:'none'
        });
        if(stopped){bmp.close();return;}
        for(const mat of mats){
          const original=mat.map!;
          const replacement=original.clone();
          replacement.source=new T.Source(bmp);
          replacement.flipY=false;
          replacement.needsUpdate=true;
          retiredMaps.add(original);mat.map=replacement;mat.needsUpdate=true;
          mat.userData.stockWidth=bmp.width;mat.userData.stockHeight=bmp.height;
        }
        loadedOverrides++;
      }
      if(loadedOverrides)caption.textContent='Editing the existing cockpit texture. Saves a new combined copy of '+baseSkin.name+'.';
      else caption.textContent='No custom texture matches the editable panels. The new copy keeps other cockpit files from '+baseSkin.name+'.';
    }else if(baseSkin){
      caption.textContent='Using the stock cockpit. Your new photo and '+baseSkin.name+' will be saved together.';
    }
    scene=new T.Scene();scene.background=new T.Color('#131820');
    scene.add(root,new T.HemisphereLight('#f0f3ff','#667480',2.45));
    const key=new T.DirectionalLight('#fff5e7',2);
    key.position.set(1,4,3);
    scene.add(key);
    const box=new T.Box3();
    const body=surfaces.filter(o=>/cockpit.*_c$/.test(o.material.userData.cockpitTexture));
    const bounded=body.length?body:surfaces;
    for(const surface of bounded)box.union(new T.Box3().setFromObject(surface));
    const center=box.getCenter(new T.Vector3()), dims=box.getSize(new T.Vector3());
    if(!Number.isFinite(dims.length())||dims.length()<=0)throw new Error('The cockpit bounds are invalid.');
    const radius=dims.length()*0.5;
    camera=new T.PerspectiveCamera(54,1,Math.max(0.005,radius*0.005),radius*25);
    renderer=new T.WebGLRenderer({antialias:true,alpha:false});
    renderer.setPixelRatio(Math.min(2,window.devicePixelRatio));
    renderer.setClearColor('#131820');
    renderer.outputColorSpace=T.SRGBColorSpace;
    photoPreview=createPhotoPreview(renderer,blockers);
    const canvas=renderer.domElement;
    stage.prepend(canvas);
    controls=new OrbitControls(camera,canvas);
    controls.enableDamping=true;
    controls.minDistance=radius*0.04;
    controls.maxDistance=radius*5;
    controls.enablePan=true;
    const forward=center.clone().sub(wholeAircraft);forward.y=0;
    const yaw=forward.lengthSq()>0.05?Math.atan2(-forward.x,-forward.z):0;
    let facing=0;
    const panel=(()=>{
      if(gauges.length<3||forward.lengthSq()<0.05)return null;
      const f=forward.clone().normalize();
      const front=gauges.sort((a,b)=>b.dot(f)-a.dot(f)).slice(0,Math.ceil(gauges.length*.70));
      return front.reduce((v,p)=>v.add(p),new T.Vector3()).multiplyScalar(1/front.length);
    })();
    reset=()=>{
      if(!camera||!controls)return;
      const a=yaw+facing*Math.PI/2;
      const dir=new T.Vector3(Math.sin(a),0,Math.cos(a));
      const cabin= Math.min(dims.x,dims.z);
      camera.position.copy(center).addScaledVector(dir,Math.max(0.35,cabin*0.52));
      camera.position.y+=dims.y*0.14;
      controls.target.copy(center).addScaledVector(dir,-Math.max(0.30,cabin*0.47));
      controls.target.y+=dims.y*0.04;
      if(panel&&facing===0){
        camera.position.copy(panel).addScaledVector(dir,Math.max(0.52,cabin*0.43));
        camera.position.y+=dims.y*.16;
        controls.target.copy(panel);
        controls.target.y+=dims.y*.02;
      }
      controls.update();
    };
    const turn=get<HTMLButtonElement>('[data-ce=turn]');
    turn.disabled=false;
    turn.onclick=()=>{facing=(facing+1)%4;reset();};
    const shot=get<HTMLButtonElement>('[data-ce=snapshot]');
    shot.disabled=false;
    shot.onclick=()=>{
      if(!renderer||!scene||!camera)return;
      renderer.render(scene,camera);
      const a=document.createElement('a');
      a.href=canvas.toDataURL('image/png');
      a.download=slug+'-cockpit-preview.png';
      a.click();
    };
    reset();
    const ray=new T.Raycaster(), cursor=new T.Vector2();
    function hit(e:PointerEvent){
      if(!camera)return;
      const r=canvas.getBoundingClientRect();
      cursor.set((e.clientX-r.left)/r.width*2-1,-((e.clientY-r.top)/r.height)*2+1);
      ray.setFromCamera(cursor,camera);
      const first=ray.intersectObjects(blockers,false)[0];
      if(!first||!first.face||!isSurface(first.object))return;
      const normal=new T.Vector3().copy(first.face.normal)
        .applyMatrix3(new T.Matrix3().getNormalMatrix(first.object.matrixWorld)).normalize();
      if(normal.dot(ray.ray.direction)>0)normal.negate();
      selection={mesh:first.object,point:first.point,normal};
      enableSliders(true);remove.disabled=false;
      placing=false;
      getHint();
      redraw();
    }
    canvas.addEventListener('pointerdown',e=>{
      if(e.button!==0||!photo||!controls)return;
      if(!placing&&decal){
        const r=canvas.getBoundingClientRect();
        ray.setFromCamera(cursor.set((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),camera!);
        if(!ray.intersectObject(decal,false).length)return;
      }else if(!placing)return;
      controls.enabled=false;
      dragging=true;
      canvas.setPointerCapture(e.pointerId);
      hit(e);
    },true);
    canvas.addEventListener('pointermove',e=>{if(dragging)hit(e);});
    for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,()=>{
      dragging=false;if(controls)controls.enabled=true;
    });
    save.onclick=async()=>{
      if(!selection||!renderer||!photo||!decal||saving)return;
      const asset=String(selection.mesh.material.userData.cockpitTexture);
      const tex=selection.mesh.material.map?.image as {width:number;height:number}|undefined;
      const {stockWidth,stockHeight}=selection.mesh.material.userData;
      const verifiedDimensions=Number.isInteger(stockWidth)&&Number.isInteger(stockHeight)&&stockWidth>0&&stockHeight>0;
      const stockW=verifiedDimensions?stockWidth:tex?.width;
      const stockH=verifiedDimensions?stockHeight:tex?.height;
      if(!stockW||!stockH){feedback('Pick another panel to save this photo.','error');return;}
      saving=true;save.disabled=true;saveCard.hidden=true;void playSound('start');feedback('Saving your cockpit skin…');
      try{
        await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
        if(stopped||!renderer||!selection||!photo)return;
        photoPreview?.update();
        const uploadThumb=bitmap?captureCockpitPreview(bitmap,true).catch(()=>null):Promise.resolve(null);
        const largePreview=bitmap&&(bitmap.width>420||bitmap.height>260)?
          captureCockpitPreview(bitmap,true,1600,1200).catch(()=>null):Promise.resolve(null);
        const thumb=scene&&camera?(renderer.render(scene,camera),captureCockpitPreview(renderer.domElement).catch(()=>null)):Promise.resolve(null);
        const w=size();
        const [atlasWidth,atlasHeight]=photoAtlasSize(stockW,stockH,renderer.capabilities.maxTextureSize);
        const patch=bakePatch(renderer,blockers,selection,photo,rotate(),w,w/aspect,atlasWidth,atlasHeight,effects());
        const result=await invoke<{name:string;width:number;height:number}>('save_cockpit_photo',patch.rgba,{headers:{
          ...(baseSkin?{'x-exterior-folder':encodeURIComponent(baseSkin.folder)}:{}),
          'x-aircraft':slug,'x-stock-texture':asset,'x-stock-width':String(atlasWidth),'x-stock-height':String(atlasHeight),
          'x-patch-x':String(patch.x),'x-patch-y':String(patch.y),'x-patch-width':String(patch.width),'x-patch-height':String(patch.height),
        }});
        const remember=(value:Promise<Blob|null>,store:(name:string,thumb:Blob)=>Promise<void>)=>
          value.then(blob=>blob?store(result.name,blob):undefined).catch(()=>{});
        await Promise.all([remember(uploadThumb,storeUploadedCockpitPreview),remember(largePreview,storeCockpitLargePreview),remember(thumb,storeCockpitPreview)]);
        void playSound('done');
        baseSkin?.onSaved?.();
        if(!stopped)showSavedSkin(result);
        void openSkinFolderIfEnabled(result.name,'live').catch(e=>report(e,'Could not show saved cockpit skin'));
      }catch(e){if(!stopped){void playSound('error');report(e,'Could not save cockpit for '+slug);feedback(e instanceof Error?e.message:typeof e==='string'?e:'Could not save the cockpit skin.','error');}}
      finally{saving=false;if(!stopped)save.disabled=!decal||effects().opacity===0;}
    };
    observer=new ResizeObserver(()=>{
      if(!camera||!renderer)return;
      const w=stage.clientWidth,h=stage.clientHeight;
      if(w>0&&h>0){camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h);}
    });
    observer.observe(stage);
    const render=()=>{
      frame=0;
      if(stopped||document.documentElement.hasAttribute('data-match-paused')||!renderer||!camera||!scene)return;
      controls?.update();
      photoPreview?.update();
      renderer.render(scene,camera);
      frame=requestAnimationFrame(render);
    };
    if(photo){photo.anisotropy=renderer.capabilities.getMaxAnisotropy();photo.needsUpdate=true;}
    ready=true;
    setLoad(4);
    loading.classList.add('ce-load-done');
    window.setTimeout(()=>{loading.hidden=true;},220);
    place.disabled=!photo;
    placing=!!photo;
    viewTools.hidden=false;
    feedback('');
    getHint();
    syncRendering=()=>{
      if(document.documentElement.hasAttribute('data-match-paused')){
        if(frame)cancelAnimationFrame(frame);
        frame=0;
      }else if(!frame&&!stopped)frame=requestAnimationFrame(render);
    };
    window.addEventListener('studio-match-mode',syncRendering);
    syncRendering();
  }catch(e){
    loading.hidden=true;
    if(!stopped){
      const reason=e instanceof Error?e.message:String(e);
      report(e,'Could not open cockpit for '+slug);
      const advice=/no verified 3D cockpit|no editable|no visible surfaces|128 MB|missing cockpit/i.test(reason)
        ?'This aircraft is not available in the 3D editor. You can try creating a cockpit template.'
        :'Could not open the cockpit. Try reopening the editor.';
      feedback(advice,'error');
    }
  }
}
