import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

function fixture(){
  const source=readFileSync(new URL('./aircraft-preview.ts',import.meta.url),'utf8');
  const fragment=source.slice(source.indexOf('let lastPacket:'),source.indexOf('function call<T>'));
  const requests=[];
  const responses=[];
  const context={
    clearTimeout(){},window:{setTimeout(expire){context.expire=expire;}},
    native(_slug,_target,folder,previous){
      requests.push({folder,previous:previous&&Array.from(previous)});
      return new Uint32Array(responses.shift()).buffer;
    },
  };
  runInNewContext(ts.transpile(fragment,{target:ts.ScriptTarget.ES2022}),context);
  const read=(name,signal=new AbortController().signal)=>context.readAircraft('plane','live',name,signal);
  return {requests,responses,read,expire:()=>context.expire()};
}

test('reuses unchanged aircraft data and replaces only the paint section on a variant',async()=>{
  const {requests,responses,read,expire}=fixture();
  const first=[1,2,8,42,43,91,92],next=[1,3,8,93],other=[4,5,4,50,94];
  responses.push(first,[0],next,other,first);
  const bytes=await read('original');
  assert.equal(await read('original'),bytes);
  assert.deepEqual([...new Uint32Array(await read('variant'))],[1,3,8,42,43,93]);
  assert.deepEqual([...new Uint32Array(await read('other'))],other);
  expire();
  await read('original');
  assert.deepEqual(requests.map(r=>r.previous),[undefined,[1,2],[1,2],[1,3],undefined]);
});

test('a late native result cannot replace the last preview after dismissal',async()=>{
  const {responses,read}=fixture();
  const controller=new AbortController();
  responses.push([1,2,4,41,90],[3,4,4,42,91],[0]);
  const first=await read('A');
  const cancelled=read('B',controller.signal);
  controller.abort();
  await assert.rejects(cancelled,{name:'AbortError'});
  assert.equal(await read('A'),first);
});
