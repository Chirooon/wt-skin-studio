import assert from 'node:assert/strict';
import {test} from 'node:test';
import {autoFeedBatch,autoFeedLimit,createFeedRequestGate,shouldAutoPage} from './feed-paging.ts';

test('autofills sparse filters and non-scrollable views without a scroll event',()=>{
  const ready={hasMore:true,busy:false,paused:false,remaining:12,nearEnd:false,restrictive:true,visible:1};
  assert.equal(shouldAutoPage(ready),true);
  assert.equal(shouldAutoPage({...ready,visible:8}),false);
  assert.equal(shouldAutoPage({...ready,restrictive:false}),false);
  assert.equal(shouldAutoPage({...ready,restrictive:false,nearEnd:true,visible:0}),true);
});

test('stops automatic batches at the configured budget, on failure and at the final page',()=>{
  const ready={hasMore:true,busy:false,paused:false,remaining:autoFeedLimit,nearEnd:true,restrictive:true,visible:0};
  const calls=[];
  while(shouldAutoPage(ready)){
    const count=Math.min(ready.remaining,autoFeedBatch);
    ready.remaining-=count; calls.push(count);
  }
  assert.deepEqual(calls,[4,4,4]);
  for(const stop of [{hasMore:false},{busy:true},{paused:true}]){
    assert.equal(shouldAutoPage({...ready,remaining:4,...stop}),false);
  }
});

test('request gate serializes generations, paces retries and skips stale queued work',async()=>{
  let t=0;
  const waits=[],starts=[];
  const gate=createFeedRequestGate(420,()=>t,async ms=>{waits.push(ms);t+=ms;});
  let release;
  let stale=false;
  const a=gate(()=>true,()=>{starts.push('live');return new Promise(ok=>{release=ok;});});
  await Promise.resolve();
  const b=gate(()=>!stale,async()=>{starts.push('stale');return 2;});
  const c=gate(()=>true,async()=>{starts.push('new');return 3;});
  stale=true;
  assert.deepEqual(starts,['live']);
  release(1);
  assert.deepEqual(await Promise.all([a,b,c]),[1,undefined,3]);
  assert.deepEqual(starts,['live','new']);
  assert.deepEqual(waits,[420]);
  await assert.rejects(gate(()=>true,async()=>{throw new Error('request failed');}),/request failed/);
  assert.equal(await gate(()=>true,async()=>4),4);
  assert.deepEqual(waits,[420,420,420]);
});
