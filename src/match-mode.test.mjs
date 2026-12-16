import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMatchGuard,matchPollInterval} from './match-mode.ts';

test('polls every second and enters immediately on map confirmation',()=>{
  const guard=createMatchGuard();
  assert.equal(matchPollInterval,1000);
  assert.equal(guard.observe(null,true),false);
  assert.equal(guard.observe(false,true),false);
  assert.equal(guard.observe(true,true),true);
});

test('holds through brief map failures and resumes after the hangar is confirmed',()=>{
  const guard=createMatchGuard();
  guard.observe(true,true);
  for(const signal of [false,null,false,false,true,false,false])assert.equal(guard.observe(signal,true),true);
  assert.equal(guard.observe(false,true),false);
});

test('ignoring lasts for only one detected match and game exit resets it',()=>{
  const guard=createMatchGuard();
  assert.equal(guard.observe(true,true),true);
  guard.ignore();
  assert.equal(guard.observe(true,true),false);
  assert.equal(guard.observe(null,false),false);
  assert.equal(guard.observe(null,false),false);
  assert.equal(guard.observe(null,false),false);
  assert.equal(guard.observe(true,true),true);
});
