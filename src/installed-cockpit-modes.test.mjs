import assert from'node:assert/strict';
import test from'node:test';
import {readFileSync} from'node:fs';
import {runInNewContext} from'node:vm';
import ts from'typescript';

const code=readFileSync('src/main.ts','utf8');
const body=code.slice(code.indexOf('type InstalledCockpitMode='),code.indexOf('async function editInstalledCockpit(')).replace("await import('./cockpit-editor')","fakeEditor");
const script=ts.transpileModule(body,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
class Element{
  constructor(tag,cls,text){Object.assign(this,{tag,cls,text,children:[],handlers:{},attrs:{}});}
  append(...nodes){this.children.push(...nodes);}
  setAttribute(name,value){this.attrs[name]=value;}
  addEventListener(name,fn){this.handlers[name]=fn;}
  showModal(){this.open=true;}
  close(){this.open=false;this.handlers.close?.();}
  remove(){this.removed=true;}
}
function setup({withProject=true,overrides=true,empty=false}={}){
  const modals=[],calls=[],opened=[];
  const selected={folder:'Fixture',aircraft:'f-5c'};
  const original={version:1,layers:empty?[]:[{name:'photo.png'}]};
  const data=withProject?new TextEncoder().encode(JSON.stringify(original)).buffer:new Uint8Array();
  const scope={
    el:(...args)=>new Element(...args),iconButton:(a,b,fn)=>({onclick:fn}),glyph:icon=>icon,
    document:{body:{append:node=>modals.push(node)}},TextDecoder,ArrayBuffer,Uint8Array,
    findCockpitBases:async()=>[selected],chooseCockpitBase:async list=>list[0],aircraftTitle:x=>x,
    fakeEditor:{showCockpitEditor:async(...a)=>opened.push(a)},
    invoke:async(name,options)=>{calls.push([name,options]);return name==='inspect_skin_cockpit'?{...selected,name:'Fixture',overrides}:data;},
    game:{target:'live'},log(){},refreshInstalled(){}
  };
  const entry=runInNewContext(script+'\n({launchSkinCockpit,chooseInstalledCockpitMode})',scope);
  const buttons=()=>modals[0].children[2].children;
  return {entry,modals,buttons,opened,calls,original};
}
async function waitModal(x){
  for(let i=0;i<50&&!x.modals.length;i++) await new Promise(resolve=>setImmediate(resolve));
  assert.equal(x.modals.length,1);
}
for(const [i,mode] of ['edit','reset','add'].entries()){
  test('Installed selects '+mode,async()=>{
    const x=setup();
    const flow=x.entry.launchSkinCockpit(['Fixture'],null,()=>true,()=>{},undefined,true);
    await waitModal(x);
    assert.deepEqual(x.buttons().map(row=>row.children[1].children[0].text),['Edit existing','Start new','Add more photos']);
    x.buttons()[i].onclick();
    await flow;
    const options=x.opened[0][2];
    assert.equal(options.folder,'Fixture');
    assert.equal(options.mode,mode);
    assert.equal(JSON.stringify(options.project),mode==='reset'?undefined:JSON.stringify(x.original));
  });
}
test('legacy choice cannot move baked photos, but can add to them',async()=>{
  const x=setup({withProject:false});
  const flow=x.entry.launchSkinCockpit(['Fixture'],undefined,()=>true,()=>{},undefined,true);
  await waitModal(x);
  assert.deepEqual(x.buttons().map(row=>row.children[1].children[0].text),['Start new','Add more photos']);
  x.buttons()[1].onclick();
  await flow;
  assert.equal(x.opened[0][2].mode,'add');
  assert.equal(x.opened[0][2].project,undefined);
});
test('an empty project does not show Edit existing',async()=>{
  const x=setup({empty:true});
  const flow=x.entry.launchSkinCockpit(['Fixture'],undefined,()=>true,()=>{},undefined,true);
  await waitModal(x);
  assert.deepEqual(x.buttons().map(row=>row.children[1].children[0].text),['Start new','Add more photos']);
  x.modals[0].close();
  await flow;
});
test('closing picker does not start editor or write files',async()=>{
  const x=setup();
  const flow=x.entry.launchSkinCockpit(['Fixture'],undefined,()=>true,()=>{},undefined,true);
  await waitModal(x);
  x.modals[0].close();
  await flow;
  assert.equal(x.opened.length,0);
  assert.equal(x.calls.length,2);
});
test('Browse copies and plain Installed exteriors keep their old launch path',async()=>{
  for(const [installed,overrides] of [[false,true],[true,false]]){
    const x=setup({overrides});
    await x.entry.launchSkinCockpit(['Fixture'],undefined,()=>true,()=>{},undefined,installed);
    assert.equal(x.modals.length,0);
    assert.equal(x.calls[0][0],'inspect_skin_cockpit');
    assert.equal(x.calls.length,overrides?2:1);
    assert.equal(x.opened[0][2].mode,undefined);
    assert.equal(JSON.stringify(x.opened[0][2].project),overrides?JSON.stringify(x.original):undefined);
  }
});
