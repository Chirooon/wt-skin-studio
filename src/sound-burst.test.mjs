import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const raw=readFileSync(new URL('./sound-burst.ts',import.meta.url),'utf8');
const js=ts.transpileModule(raw,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {createSoundBurstGate}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
test('batch completions produce one success until a quiet gap',()=>{
  const gate=createSoundBurstGate();
  assert.equal(gate.allow('done',0),true);
  assert.equal(gate.allow('done',300),false);
  assert.equal(gate.allow('done',1450),false);
  assert.equal(gate.allow('done',2700),false);
  assert.equal(gate.allow('done',4250),true);
});
test('a playing success is not restarted or interrupted by a download click',()=>{
  const gate=createSoundBurstGate();
  assert.equal(gate.allow('done',0),true);
  assert.equal(gate.allow('start',100,'done'),false);
  assert.equal(gate.allow('done',2000,'done'),false);
  assert.equal(gate.allow('done',4250),true);
});
test('reset and failures behave independently of completion clusters',()=>{
  const gate=createSoundBurstGate();
  assert.equal(gate.allow('done',0),true);
  assert.equal(gate.allow('error',100),true);
  assert.equal(gate.allow('error',200),false);
  gate.reset();
  assert.equal(gate.allow('done',300),true);
});
