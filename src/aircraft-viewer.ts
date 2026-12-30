import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';

type Part={geometry:THREE.BufferGeometry;map:number;glass:boolean};

// The native response is aligned, little-endian and shared by every typed view.
// Keep vertex attributes interleaved all the way to the GPU.
function unpack(buffer:ArrayBuffer){
  let offset=12; // model generation, paint generation, length of mesh section
  const header=new DataView(buffer);
  const word=()=>{const v=header.getUint32(offset,true);offset+=4;return v;};
  const parts:Part[]=[],textures:THREE.DataTexture[]=[];
  const total=word();
  for(let i=0;i<total;i++){
    const vertices=word(),indices=word(),map=word(),glass=Boolean(word());
    const geometry=new THREE.BufferGeometry();
    const data=new THREE.InterleavedBuffer(new Float32Array(buffer,offset,vertices*8),8);
    geometry.setAttribute('position',new THREE.InterleavedBufferAttribute(data,3,0));
    geometry.setAttribute('normal',new THREE.InterleavedBufferAttribute(data,3,3));
    geometry.setAttribute('uv',new THREE.InterleavedBufferAttribute(data,2,6));
    offset+=vertices*32;
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(buffer,offset,indices),1));
    offset+=indices*4;
    parts.push({geometry,map,glass});
  }
  const count=word()&0x3fffffff;
  for(let i=0;i<count;i++){
    const width=word(),height=word();
    if(!width||!height){textures.length++;continue;}
    const size=width*height*4;
    const texture=new THREE.DataTexture(new Uint8Array(buffer,offset,size),width,height);
    offset+=size;
    texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
    texture.colorSpace=THREE.SRGBColorSpace;
    texture.generateMipmaps=true;
    texture.minFilter=THREE.LinearMipmapLinearFilter;
    texture.magFilter=THREE.LinearFilter;
    texture.anisotropy=4;
    texture.needsUpdate=true;
    textures.push(texture);
  }
  if(offset!==buffer.byteLength||!parts.length)throw Error('Invalid aircraft preview.');
  return {parts,textures};
}

// Set up lighting while the skin is being read. Only the renderer and its
// lighting survive between previews. Release them after a short idle period.
let studio:{renderer:THREE.WebGLRenderer;environment:THREE.WebGLRenderTarget}|undefined;
let idle=0;
function releaseLighting(){
  clearTimeout(idle);
  if(!studio)return;
  studio.environment.dispose();
  studio.renderer.dispose();
  studio.renderer.forceContextLoss();
  studio=undefined;
}
function parkLighting(){
  clearTimeout(idle);
  idle=window.setTimeout(releaseLighting,30000);
}
window.addEventListener('studio-match-mode',()=>queueMicrotask(()=>{
  if(!studio?.renderer.domElement.isConnected)releaseLighting();
}));
export function prepareLighting(){
  if(studio?.renderer.getContext().isContextLost())releaseLighting();
  if(!studio){
    const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'high-performance'});
    const room=new RoomEnvironment();
    const pmrem=new THREE.PMREMGenerator(renderer);
    try{studio={renderer,environment:pmrem.fromScene(room,.05)};}
    catch(error){renderer.dispose();renderer.forceContextLoss();throw error;}
    finally{room.dispose();pmrem.dispose();}
  }
  parkLighting();
  return studio;
}

export function mountAircraft(stage:HTMLElement,buffer:ArrayBuffer,toolbar:HTMLElement){
  const {renderer,environment}=prepareLighting();
  clearTimeout(idle);
  const canvas=renderer.domElement;
  const scene=new THREE.Scene(),plane=new THREE.Group();
  const camera=new THREE.PerspectiveCamera(32,1,0.01,100);
  const controls=new OrbitControls(camera,canvas);
  const observer=new ResizeObserver(resize);
  const resources:{dispose:()=>void}[]=[];
  let frame=0,closed=false;
  function paint(){
    if(!frame&&!closed)frame=requestAnimationFrame(()=>{frame=0;renderer.render(scene,camera);});
  }
  function resize(){
    const w=stage.clientWidth,h=stage.clientHeight;
    if(!w||!h||closed)return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.75));
    renderer.setSize(w,h,false);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    paint();
  }
  function dispose(){
    if(closed)return;
    closed=true;observer.disconnect();cancelAnimationFrame(frame);
    toolbar.onclick=null;canvas.ondblclick=null;
    controls.dispose();
    for(const item of resources)item.dispose();
    renderer.renderLists.dispose();canvas.remove();parkLighting();
  }
  try{
    const {parts,textures}=unpack(buffer);
    textures.forEach(texture=>resources.push(texture));
    for(const {geometry,map,glass} of parts){
      const texture=textures[map]??null;
      const material=new THREE.MeshStandardMaterial(glass?
        {color:0x83aabc,metalness:.3,roughness:.18,transparent:true,opacity:.37,depthWrite:false,side:THREE.DoubleSide}:
        {color:texture?0xffffff:0x545861,map:texture,metalness:.17,roughness:.62,side:THREE.DoubleSide});
      const mesh=new THREE.Mesh(geometry,material);
      mesh.castShadow=!glass;
      resources.push(geometry,material);
      plane.add(mesh);
    }
    const box=new THREE.Box3().setFromObject(plane);
    const size=box.getSize(new THREE.Vector3());
    const scale=3.7/Math.max(size.x,size.y,size.z);
    if(!Number.isFinite(scale))throw Error('Invalid aircraft size.');
    plane.scale.setScalar(scale);
    plane.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-scale);
    scene.add(plane);
    scene.environment=environment.texture;
    scene.environmentIntensity=.62;
    scene.add(new THREE.HemisphereLight(0xfff8ea,0xb4caed,1.1));
    const key=new THREE.DirectionalLight(0xfff1dc,1.7);
    key.position.set(3,6,2);
    key.castShadow=true;
    key.shadow.mapSize.set(1024,1024);
    Object.assign(key.shadow.camera,{top:3,bottom:-3,left:-3,right:3,near:.1,far:16});
    key.shadow.camera.updateProjectionMatrix();
    scene.add(key);
    renderer.shadowMap.enabled=true;
    renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate=false;
    renderer.shadowMap.needsUpdate=true;
    const ground=new THREE.Mesh(new THREE.PlaneGeometry(18,18),new THREE.ShadowMaterial({opacity:.22}));
    ground.rotation.x=-Math.PI/2;
    ground.position.y=-size.y*scale/2-.025;
    ground.receiveShadow=true;
    resources.push(ground.geometry,ground.material,key.shadow);
    scene.add(ground);
    const rim=new THREE.DirectionalLight(0xb4d5ff,1.15);
    rim.position.set(-2,1,-4);scene.add(rim);
    controls.minDistance=.5;controls.maxDistance=16;
    controls.zoomToCursor=true;
    controls.addEventListener('change',()=>{
      ground.visible=camera.position.y>ground.position.y;
      paint();
    });
    const angles:Record<string,[number,number,number]>={
      home:[.72,.6,1],top:[0,1,.0001],bottom:[0,-1,.0001],side:[0,.015,1],front:[1,.025,0],
    };
    function pose(name:string){
      const angle=angles[name]??angles.home;
      // Fit the silhouette, including wing tips on wide bombers and long noses on jets.
      const back=new THREE.Vector3(...angle).normalize();
      const right=new THREE.Vector3().crossVectors(camera.up,back).normalize();
      const up=new THREE.Vector3().crossVectors(back,right);
      const slope=Math.tan(THREE.MathUtils.degToRad(camera.fov*.5))*.84;
      const p=new THREE.Vector3();
      let distance=3;
      for(const {geometry} of parts){
        const position=geometry.getAttribute('position');
        for(let i=0;i<position.count;i++){
          p.fromBufferAttribute(position,i).multiplyScalar(scale).add(plane.position);
          const edge=Math.max(Math.abs(p.dot(right))/camera.aspect,Math.abs(p.dot(up)));
          distance=Math.max(distance,p.dot(back)+edge/slope);
        }
      }
      camera.position.copy(back).multiplyScalar(distance);
      controls.target.set(0,0,0);
      controls.update();
      paint();
    }
    stage.replaceChildren(canvas);
    resize();observer.observe(stage);pose('home');
    canvas.ondblclick=()=>pose('home');
    toolbar.onclick=event=>{
      const button=(event.target as Element).closest<HTMLElement>('[data-pose]');
      if(button)pose(button.dataset.pose!);
    };
    renderer.render(scene,camera);
    return dispose;
  }catch(e){dispose();throw e;}
}
