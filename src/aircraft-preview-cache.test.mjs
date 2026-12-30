import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';
const raw=readFileSync(new URL('./aircraft-preview-cache.ts',import.meta.url),'utf8');
const {code}=await transform(raw,{loader:'ts',format:'esm'});
const {canCacheRemotePreview,REMOTE_PREVIEW_CACHE_LIMIT,REMOTE_PREVIEW_CACHE_MS}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('retains the measured 65 MiB Kfir response without exceeding one bounded preview packet',()=>{
  assert.equal(canCacheRemotePreview('kfir',1,68202488),true);
  assert.equal(canCacheRemotePreview('plane',1,REMOTE_PREVIEW_CACHE_LIMIT),true);
  assert.equal(canCacheRemotePreview('plane',1,REMOTE_PREVIEW_CACHE_LIMIT+1),false);
  assert.equal(canCacheRemotePreview('',1,68202488),false);
  assert.equal(canCacheRemotePreview('plane',2,68202488),false);
  assert.equal(REMOTE_PREVIEW_CACHE_MS,120000);
});
