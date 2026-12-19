import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

test('enlarged cockpit screenshot alone accepts a local photo inset and frees it upon close',()=>{
  const text=readFileSync(new URL('./main.ts',import.meta.url),'utf8');
  assert.match(text,/showZoomable\(preview,blob,\(\)=>uploadedCockpitPreview\(item.id\)\)/);
  assert.match(text,/showZoomable\(preview,src\)/);
  const viewer={
    open:false,children:[],append(el){this.children.push(el);},
    querySelector(){return this.children[0];},
    addEventListener(_name,fn){this.onclose=fn;},
  };
  const art={removeAttribute(name){delete this[name];}};
  const nodes={'image-viewer':viewer,'image-viewer-art':art,'image-viewer-close':{}};
  const revocations=[];
  let id=0;
  const start=text.indexOf('let ownedViewerUrl:');
  const end=text.indexOf('type CockpitSelection',start);
  const cleanupStart=text.indexOf("const imageViewer=q<HTMLDialogElement>('image-viewer');");
  const cleanupEnd=text.indexOf('useBackdropDismiss(imageViewer);',cleanupStart);
  const fragment=text.slice(start,end)+text.slice(cleanupStart,cleanupEnd)+'\nglobalThis.openTestImage=showImageSource;';
  const context={q:key=>nodes[key],el:()=>({remove(){viewer.children=[];}}),tr:v=>v,matchPaused:false,
    showPreview(win){win.open=true;},URL:{createObjectURL(){return 'blob:test/'+(++id);},revokeObjectURL(url){revocations.push(url);}},
  };
  runInNewContext(ts.transpile(fragment),context);
  context.openTestImage(new Blob(['screenshot']),'Cockpit',{},new Blob(['photo']));
  assert.equal(art.src,'blob:test/1');
  assert.equal(viewer.children[0].src,'blob:test/2');
  viewer.open=false;viewer.onclose();
  assert.deepEqual(revocations,['blob:test/1','blob:test/2']);
  assert.equal(viewer.children.length,0);
  context.openTestImage('https://example.test/generic.png','Generic',{});
  assert.equal(viewer.children.length,0);
  assert.equal(art.src,'https://example.test/generic.png');
});