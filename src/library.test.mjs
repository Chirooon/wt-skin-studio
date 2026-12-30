import {test} from 'node:test';
import assert from 'node:assert/strict';
import {libraryItems, matchesTerms, searchTerms, retainVisible, selectRange} from './library.ts';

const jet={name:'F-4E Phantom II',slug:'f-4e',country:'usa',vehicle_type:'aircraft',vehicle_class:'fighter'};
const items=[
  {id:'custom_café',title:'Scheme 10',size:80,changedAt:1,vehicles:[jet],cockpitAircraft:['f-4e']},
  {id:'v2',title:'Scheme 2',size:150,changedAt:2,vehicles:[],post:'saved'},
  {id:'local.blk',title:'Сокол',size:12,changedAt:3,vehicles:[],post:'unsaved'},
];
function ids(kind='all',query='',sort='recent'){
  return libraryItems(items,{query,kind,sort,current:'f-4e',favorites:new Set(['saved']),countryName:c=>c==='usa'?'America':c}).map(v=>v.id);
}

test('library search combines vehicle, folder, and skin terms, ignoring punctuation and accents',()=>{
  assert.deepEqual(ids('all','phantom f4e america scheme cafe'),['custom_café']);
  assert.deepEqual(ids('all','СОКОЛ'),['local.blk']);
  assert.deepEqual(ids('all','f4e unrelated'),[]);
  assert.equal(matchesTerms(searchTerms('F-4E'),[undefined,'F4E']),true);
});
test('origin, cockpit, current vehicle and saved filters honor metadata',()=>{
  for(const kind of ['local','cockpit','current'])assert.deepEqual(ids(kind),['custom_café']);
  assert.deepEqual(ids('online'),['local.blk','v2']);
  assert.deepEqual(ids('saved'),['v2']);
  assert.deepEqual(ids('online','scheme'),['v2']);
});
test('sorts numerically without reordering the backing library',()=>{
  assert.deepEqual(ids(),['local.blk','v2','custom_café']);
  assert.deepEqual(ids('all','','oldest'),['custom_café','v2','local.blk']);
  assert.deepEqual(ids('all','','size'),['v2','custom_café','local.blk']);
  assert.deepEqual(ids('all','scheme','name'),['v2','custom_café']);
  assert.equal(items[0].id,'custom_café');
});
test('range selection works in both directions and drops filtered or busy items',()=>{
  const selected=new Set();
  selectRange(selected,ids(),'custom_café','local.blk',true);
  assert.deepEqual([...selected],ids());
  selectRange(selected,ids(),'local.blk','v2',false);
  assert.deepEqual([...selected],['custom_café']);
  selectRange(selected,ids(),'gone','v2',true);
  assert.equal(selected.size,2);
  retainVisible(selected,[items[1]]);
  assert.deepEqual([...selected],['v2']);
  retainVisible(selected,[]);
  assert.equal(selected.size,0);
});
