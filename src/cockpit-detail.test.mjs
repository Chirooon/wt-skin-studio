import assert from 'node:assert/strict';
import {test} from 'node:test';
import {restorePhotoAcutance} from './cockpit-detail.ts';

function strip(levels,alpha=255){
  return Uint8Array.from(Array.from({length:5},()=>levels.flatMap(level=>[level,level,level,alpha])).flat());
}

test('very small baked photos keep a crisper edge without inventing contrast beyond their colors',()=>{
  const width=7,levels=[25,25,40,130,155,155,155];
  const photo=strip(levels);
  const left=(2*width+2)*4,right=left+4;
  const original=photo[right]-photo[left];
  restorePhotoAcutance(photo,width,5,1);
  assert.ok(photo[right]-photo[left]>=original+16);
  assert.ok(photo.every((value,index)=>index%4===3 ? value===255 : value>=25&&value<=155));
  assert.equal(photo[(2*width+5)*4],155);
});

test('flat/ramped gradients and coverage edges are left alone',()=>{
  const gradient=strip([16,32,48,64,80,96,112],128);
  const untouched=gradient.slice();
  restorePhotoAcutance(gradient,7,5,.5);
  assert.deepEqual(gradient,untouched);
  const cutout=strip([25,25,40,130,155,155,155]);
  const edge=(2*7+2)*4, near=edge+4;
  cutout[edge+3]=80;
  const before=cutout.slice();
  restorePhotoAcutance(cutout,7,5,1);
  assert.deepEqual(cutout.slice(edge,near+4),before.slice(edge,near+4));
  assert.ok(cutout.every((value,index)=>index%4!==3||value===before[index]));
});
