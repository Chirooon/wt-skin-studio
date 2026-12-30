import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fullImage,loadPreview,previewIndex} from './preview.ts';

const thumb='https://cdn-live.warthunder.com/uploads/be/63/6b/abc123_lq/F-4.jpg';
test('larger image URLs only apply to WT Live thumbnail paths',()=>{
  assert.equal(fullImage(thumb),thumb.replace('_lq/','/'));
  for(const url of ['blob:example','https://other.invalid/uploads/abc_lq/test.jpg',thumb.replace('uploads','other'),thumb.replace('_lq','')]){
    assert.equal(fullImage(url),url);
  }
});
test('if the larger photo fails, use the thumbnail exactly once',()=>{
  let failed=0;
  const art={getAttribute(key){return this[key];}};
  loadPreview(art,thumb,()=>failed++);
  assert.equal(art.src,fullImage(thumb));
  art.onerror();
  assert.equal(art.src,thumb);
  assert.equal(failed,0);
  art.onerror();
  assert.equal(failed,1);
});
test('wraps around galleries and handles missing images',()=>{
  assert.equal(previewIndex(4,4),0);
  assert.equal(previewIndex(-1,4),3);
  assert.equal(previewIndex(1,1),0);
  assert.equal(previewIndex(-1,0),0);
});
