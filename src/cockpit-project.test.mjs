import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import ts from 'typescript';

const encode=(value)=>'data:text/javascript;base64,'+Buffer.from(value).toString('base64');
const compile=(name)=>ts.transpileModule(readFileSync(new URL(name,import.meta.url),'utf8'),{
  compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022},
}).outputText;
const effects=encode(compile('./cockpit-effects.ts'));
const {parseCockpitProject,photoDefaults,restorePhotoSource,PHOTO_LIMIT}=await import(encode(compile('./cockpit-project.ts').replace("'./cockpit-effects'",JSON.stringify(effects))));
const frame={name:'1.png',mime:'image/png',source:'AQID',mesh:1,asset:'panel_c',geometry:[55,60],signature:'123456ab',
  point:[1,2,3],normal:[0,0,1],values:photoDefaults(),frame:'none'};
const project=(layers)=>({version:1,aircraft:'test',layers});

test('cockpit project round trips photo bytes and independent effects for multiple layers',async()=>{
  const data=project([frame,{...frame,name:'2.png',point:[2,3,4],values:{...photoDefaults(),rotate:45,wear:100}}]);
  const restored=parseCockpitProject(JSON.parse(JSON.stringify(data)),'test');
  assert.deepEqual(restored,data);
  restored.layers[1].values.rotate=20;
  assert.equal(restored.layers[0].values.rotate,0);
  assert.deepEqual([...new Uint8Array(await restorePhotoSource(restored.layers[0].source,restored.layers[0].mime).arrayBuffer())],[1,2,3]);
  assert.deepEqual(parseCockpitProject(project([]),'test').layers,[]);
});

test('invalid project layers are rejected rather than being partially restored',()=>{
  assert.throws(()=>parseCockpitProject(project([frame]),'other'));
  assert.throws(()=>parseCockpitProject(project(Array(PHOTO_LIMIT+1).fill(frame)),'test'));
  for(const invalid of [{...frame,signature:'wrong'},{...frame,mime:'text/html'},
    {...frame,values:{...photoDefaults(),rotate:181}},{...frame,normal:[0,0,0]}]){
    assert.throws(()=>parseCockpitProject(project([frame,invalid]),'test'));
  }
});
