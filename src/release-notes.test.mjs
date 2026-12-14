import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';
const raw=readFileSync(new URL('./release-notes.ts',import.meta.url),'utf8');
const {code}=await transform(raw,{loader:'ts',format:'esm'});
const {normalizeReleaseNotes}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));

test('release notes accept only versioned public stable releases in numeric order',()=>{
  const results=normalizeReleaseNotes([
    {tag_name:'v4.0.9',name:'Older',body:'- Short note'},
    {tag_name:'v4.0.11',name:'Later',body:'## Highlight: **A better library**\n- New update'},
    {tag_name:'v4.1.0',name:'Hidden',draft:true},
    {tag_name:'v5.0.0',name:'Preview',prerelease:true},
    {tag_name:'v4.1.4/../../account',name:'Bad',body:'- No'},
    {tag_name:'v4.0.9',name:'Duplicate'},
  ]);
  assert.deepEqual(results.map(n=>n.tag),['v4.0.11','v4.0.9']);
  assert.equal(results[0].highlight,'A better library');
  assert.equal(results[1].title,'Older');
  assert.equal(results[1].highlight,undefined);
});

test('release note text never needs to interpret links, images or markup',()=>{
  const [result]=normalizeReleaseNotes([{tag_name:'v4.0.12',name:'**Small fixes**',body:'## Changes\n- [The **gallery**](https://example.invalid) is faster.\n- ![image](https://example.invalid/img.png) <img src=x> Better focus.\n- Third\n- Fourth\n- Fifth'}]);
  assert.equal(result.title,'Small fixes');
  assert.deepEqual(result.lines,['The gallery is faster.','Better focus.','Third','Fourth']);
});