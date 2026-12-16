import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

class Element {
  constructor(tag=''){this.tag=tag;this.children=[];this.dataset={};this.attributes={};this.value='';this.textContent='';this.isConnected=true;const classes=new Set();this.classList={toggle:(name,on)=>on?classes.add(name):classes.delete(name),contains:name=>classes.has(name)};}
  append(...items){this.children.push(...items);}
  prepend(item){this.children.unshift(item);}
  replaceChildren(...items){this.children=items;}
  setAttribute(name,value){this.attributes[name]=value;}
  get firstElementChild(){return this.children[0];}
  querySelector(selector){return this.children.find(child=>'.'+child.className===selector);}
  querySelectorAll(selector){return this.children.filter(child=>child.tag==='button'&&(!selector.includes('data-id')||child.dataset.id));}
}
class ImageElement extends Element {}
function fixture(){
  const nodes=new Map();
  const document={
    getElementById(id){if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);},
    createElement:tag=>tag==='img'?new ImageElement(tag):new Element(tag),createElementNS:(_,tag)=>new Element(tag),
  };
  const get=id=>document.getElementById('merge-'+id);
  const ships=[
    {id:'folder-11|tomcat_a',name:'Folder 11',aircraft:'tomcat_a',origin:'studio'},
    {id:'folder-11|tornado_mfg',name:'Folder 11',aircraft:'tornado_mfg'},
    {id:'different_plane',name:'Different folder',aircraft:'mirage_a'},
  ];
  const skins=[
    {id:'mfg_green',name:'mfg_green',aircraft:'tornado_mfg'},
    {id:'wrong_variant',name:'Wrong exterior',aircraft:'tornado_gr1'},
    {id:'tomcat_a',name:'Tomcat exterior',aircraft:'tomcat_a'},
  ];
  const names={mirage_a:'Mirage',tomcat_a:'F-14A Tomcat',tornado_mfg:'Tornado IDS MFG'};
  const calls=[],sounds=[],folderOpens=[],previewCopies=[];
  const js=ts.transpileModule(readFileSync(new URL('./skin-merge.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={};
  runInNewContext(js,{exports,document,URL,Blob,HTMLImageElement:ImageElement,HTMLElement:Element,
    require(id){
      if(id==='./i18n')return {tr:s=>s};
      if(id==='./sound')return {playSound:key=>sounds.push(key)};
      if(id==='./skin-folder-preference')return {
        openSkinFolder:async(name,target)=>folderOpens.push({name,target,auto:false}),
        openSkinFolderIfEnabled:async(name,target)=>folderOpens.push({name,target,auto:true})
      };
      if(id==='./vehicle-picker')return {artUrl:()=>''};
      if(id==='./cockpit-snapshot-queue')return {queueCockpitSnapshot(){}};
      if(id==='./cockpit-thumbnails')return {cockpitPreview:async()=>undefined,copyCockpitPreviews:async(source,target,snapshotId)=>previewCopies.push({source,target,snapshotId})};
      if(id==='@tauri-apps/api/core')return {invoke:async(key,args)=>{
        calls.push({key,args});
        if(key==='list_cockpit_merge_options')return {cockpits:ships,exteriors:skins};
        if(key==='merge_cockpit_skin')return {name:'new merged skin',aircraft:'tornado_mfg'};
        throw Error(key);
      }};
      throw Error(id);
    }
  });
  const refresh=exports.setupSkinMerge(()=>{},slug=>names[slug]??slug,async()=>[{id:'mfg_green',title:'Immelmann Green',thumbnail:'https://example.invalid/preview.png'},{id:'different_plane',title:'Mirage downloaded',post:'https://live.warthunder.com/post/123/en/'}],async()=> '');
  return {get,refresh,calls,sounds,folderOpens,previewCopies};
}
test('search finds a variant by aircraft name and a matching exterior by post title',async()=>{
  const {get,refresh,calls,sounds,folderOpens,previewCopies}=fixture();
  await refresh();
  assert.equal(get('selected-cockpit').classList.contains('is-empty'),true);
  assert.equal(get('selected-exterior').classList.contains('is-empty'),true);
  assert.equal(get('cockpit-count').textContent,'3');
  get('cockpit-search').value='Tornado MFG';
  get('cockpit-search').oninput();
  assert.equal(get('cockpit-count').textContent,'1');
  get('cockpit-list').children[0].onclick();
  assert.equal(get('exterior-count').textContent,'1');
  assert.equal(get('exterior-list').children[0].dataset.id,'mfg_green');
  get('exterior-search').value='wrong variant';
  get('exterior-search').oninput();
  assert.equal(get('exterior-count').textContent,'0');
  get('exterior-search').value='immelmann';
  get('exterior-search').oninput();
  assert.equal(get('exterior-count').textContent,'1');
  const row=get('exterior-list').children[0];
  const image=row.firstElementChild.firstElementChild;
  image.onload();
  assert.equal(row.firstElementChild.dataset.kind,'Skin preview');
  row.onclick();
  assert.equal(get('selected-cockpit').children[1].children[1].textContent,'Folder 11');
  assert.equal(get('selected-exterior').children[1].children[1].textContent,'Immelmann Green');
  assert.equal(get('submit').disabled,false);
  await get('form').onsubmit({preventDefault(){}});
  assert.equal(calls.at(-1).key,'merge_cockpit_skin');
  assert.deepEqual(previewCopies,[{source:'folder-11',target:'new merged skin',snapshotId:'folder-11|tornado_mfg'}]);
  assert.deepEqual(folderOpens,[{name:'new merged skin',target:'live',auto:true}]);
  get('open').onclick();
  assert.deepEqual(folderOpens.at(-1),{name:'new merged skin',target:'live',auto:false});
  assert.equal(calls.at(-1).args.cockpitId,'folder-11|tornado_mfg');
  assert.equal(calls.at(-1).args.exteriorId,'mfg_green');
  assert.match(get('status').textContent,/new merged skin/);
  assert.deepEqual(sounds,['start','done']);
});
test('compatible filter hides cockpit choices with no matching exterior',async()=>{
  const {get,refresh}=fixture();
  await refresh();
  get('match-only').onchange({currentTarget:{checked:true}});
  assert.equal(get('cockpit-count').textContent,'2');
  assert.equal(get('submit').disabled,true);
});
test('origin filter keeps Studio, documented downloads, and unknown local skins distinct',async()=>{
  const {get,refresh}=fixture();
  await refresh();
  const origin=get('cockpit-origin'), list=get('cockpit-list');
  for(const [type,expected] of [
    ['studio','folder-11|tomcat_a'],['download','different_plane'],['local','folder-11|tornado_mfg']
  ]){
    origin.value=type;origin.onchange();
    assert.equal(get('cockpit-count').textContent,'1');
    assert.equal(list.children[0].dataset.id,expected);
  }
  origin.value='template';origin.onchange();
  assert.equal(get('cockpit-count').textContent,'0');
});
