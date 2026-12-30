import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';
const raw=readFileSync(new URL('./new-year.ts',import.meta.url),'utf8');
const {code}=await transform(raw,{loader:'ts',format:'esm'});
const {shouldCelebrate,setupNewYear}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));

test('2027 starts at local midnight and only the first launch qualifies',()=>{
  assert.equal(shouldCelebrate(new Date(2026,11,31,23,59),false),false);
  assert.equal(shouldCelebrate(new Date(2027,0,1,0,0),false),true);
  assert.equal(shouldCelebrate(new Date(2027,2,2),false),true);
  assert.equal(shouldCelebrate(new Date(2027,0,1),true),false);
  assert.equal(shouldCelebrate(new Date(2028,0,1),false),false);
});

test('the first launch in 2027 shows the greeting once, then resumes onboarding',t=>{
  const store=new Map();
  const dialog={
    open:false,showModal(){this.open=true;},close(){this.open=false;this.onclose();},
    querySelector:()=>({getContext:()=>null}),
  };
  t.mock.timers.enable({apis:['Date'],now:new Date(2026,11,31,23,59,59)});
  globalThis.document={querySelector:()=>dialog};
  globalThis.localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
  t.after(()=>{delete globalThis.document;delete globalThis.localStorage;});

  const beforeMidnight=setupNewYear();
  t.mock.timers.tick(1000);
  assert.equal(beforeMidnight.maybeShow(()=>{}),false);
  assert.equal(store.size,0);

  let resumed=0;
  assert.ok(setupNewYear().maybeShow(()=>resumed++));
  assert.ok(dialog.open);
  assert.equal(resumed,0);
  assert.equal(store.size,1);
  dialog.close();
  assert.equal(resumed,1);
  assert.equal(setupNewYear().maybeShow(()=>resumed++),false);
  assert.equal(dialog.open,false);
});
