import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

test('folder only opens automatically when opted in and manual opening still works',async()=>{
  const values=new Map(), calls=[];
  const raw=readFileSync(new URL('./skin-folder-preference.ts',import.meta.url),'utf8');
  const js=ts.transpileModule(raw,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={};
  runInNewContext(js,{exports,localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)},require:()=>({invoke:async(key,args)=>{calls.push(JSON.stringify({key,...args}));}})});
  const {opensSavedSkinFolders,setOpensSavedSkinFolders,openSkinFolder,openSkinFolderIfEnabled}=exports;
  assert.equal(opensSavedSkinFolders(),false);
  await openSkinFolderIfEnabled('Cockpit + Tornado','live');
  assert.equal(calls.length,0);
  await openSkinFolder('Cockpit + Tornado','live');
  setOpensSavedSkinFolders(true);
  assert.equal(opensSavedSkinFolders(),true);
  await openSkinFolderIfEnabled('gripen-cockpit','dev');
  setOpensSavedSkinFolders(false);
  await openSkinFolderIfEnabled('another','live');
  assert.deepEqual(calls.map(s=>JSON.parse(s)),[
    {key:'show_skin_folder',name:'Cockpit + Tornado',target:'live'},
    {key:'show_skin_folder',name:'gripen-cockpit',target:'dev'},
  ]);
});