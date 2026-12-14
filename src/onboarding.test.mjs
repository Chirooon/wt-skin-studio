import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fitTourFrame, placeTourCard, shouldShowOnboarding, tourConnector, TOUR_KEY, TOUR_STEPS } from './onboarding.ts';

function storage(initial=[]){
  const values=new Map(initial);
  return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
}

test('show only for fresh storage, not an existing installation or any dismissed tour',()=>{
  assert.equal(shouldShowOnboarding(storage()),true);
  assert.equal(shouldShowOnboarding(storage([['rows','false']])),false);
  assert.equal(shouldShowOnboarding(storage([['recentVehicles','[]']])),false);
  for(const state of ['shown','done','skipped']){
    assert.equal(shouldShowOnboarding(storage([[TOUR_KEY,state]])),false);
  }
  assert.equal(shouldShowOnboarding(null),false);
  assert.equal(shouldShowOnboarding({getItem(){throw Error('blocked');}}),false);
});

test('each step highlights a real control with a single corresponding item on the entry page',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.equal(TOUR_STEPS.length,7);
  for(const {page,selector,title,body,chapter,fallback,fallbackBody} of TOUR_STEPS){
    assert.ok(html.includes('id="'+page+'"'));
    const target=selector.startsWith('#')?'id="'+selector.slice(1)+'"':selector.slice(1,-1);
    assert.equal(html.split(target).length-1,1);
    assert.ok(title&&body&&chapter);
    if(fallback){assert.ok(html.includes('id="'+fallback.slice(1)+'"'));assert.ok(fallbackBody);}
  }
});

test('locates the card near its highlight without overlap on normal and narrow windows',()=>{
  for(const [viewport,anchor] of [
    [{width:1280,height:850},{x:900,y:140,width:170,height:55}],
    [{width:800,height:580},{x:630,y:380,width:140,height:50}],
    [{width:420,height:680},{x:18,y:520,width:350,height:55}],
  ]){
    const card={width:332,height:170};
    const position=placeTourCard(viewport,card,anchor);
    assert.ok(position.x>=14&&position.y>=14);
    assert.ok(position.x+card.width<=viewport.width-14);
    assert.ok(position.y+card.height<=viewport.height-14);
    assert.ok(position.x>=anchor.x+anchor.width||position.x+card.width<=anchor.x||
      position.y>=anchor.y+anchor.height||position.y+card.height<=anchor.y);
  }
});

test('fits the actual corner shape, clips the frame and ignores hidden geometry',()=>{
  const shape={x:100,y:70,width:120,height:36};
  const viewport={x:0,y:0,width:900,height:600};
  assert.deepEqual(fitTourFrame(shape,viewport,['6px','8px 4px','50%','2px']),{
    x:97,y:67,width:126,height:42,corners:['9px 9px','11px 7px','63px 21px','5px 5px']
  });
  const partlyVisible=fitTourFrame(shape,{x:105,y:0,width:850,height:600},['6px','6px','6px','6px']);
  assert.deepEqual(partlyVisible?.corners,['0px','9px 9px','9px 9px','0px']);
  assert.equal(partlyVisible?.x,105);
  assert.equal(fitTourFrame(shape,{x:300,y:0,width:300,height:500},[]),null);
});

test('draws a short leader only when the card and the target have a clear gap',()=>{
  const anchor={x:100,y:70,width:90,height:34};
  assert.deepEqual(tourConnector(anchor,{x:105,y:125,width:160,height:170}),{x:147.5,y:107,width:1,height:15});
  assert.equal(tourConnector(anchor,{x:105,y:90,width:160,height:170}),null);
});

test('centers the card if the page target is currently unavailable',()=>{
  assert.deepEqual(placeTourCard({width:800,height:600},{width:340,height:190},null),{x:230,y:205});
});

test('fresh flow commits once, supports next/back, restores focus, and allows explicit replay',async ()=>{
  const original={window:globalThis.window,document:globalThis.document,HTMLElement:globalThis.HTMLElement};
  const store=storage();
  let activePage='about';
  let document;
  class FixtureElement extends EventTarget{
    constructor(tag){super();this.tag=tag;this.children=[];this.style={};this.dataset={};this.className='';this.open=false;this.isConnected=true;this.classList={add(){}};}
    append(el){this.children.push(el);el.parent=this;}
    remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}
    setAttribute(){}
    focus(){document.activeElement=this;}
    getBoundingClientRect(){return {x:500,y:100,left:500,top:100,right:600,bottom:136,width:100,height:36};}
    getClientRects(){return [this.getBoundingClientRect()];}
    showModal(){this.open=true;}
    close(){this.open=false;}
    scrollIntoView(){}
  }
  const launcher=new FixtureElement('button');
  const target=new FixtureElement('button');
  document=new class extends EventTarget{
    body=new FixtureElement('body');
    activeElement=launcher;
    createElement(tag){return new FixtureElement(tag);}
    querySelector(selector){
      if(selector==='dialog[open]')return this.body.children.find(el=>el.open);
      if(selector==='[data-nav][aria-current="page"]')return {dataset:{nav:activePage}};
      return target;
    }
  };
  const window=Object.assign(new EventTarget(),{innerWidth:1000,innerHeight:650,localStorage:store,
    requestAnimationFrame:()=>1,cancelAnimationFrame:()=>{},matchMedia:()=>({matches:true})});
  Object.assign(globalThis,{window,document,HTMLElement:FixtureElement});
  const get=(name,root=document.body)=>{
    if(root.className===name)return root;
    for(const child of root.children){const found=get(name,child);if(found)return found;}
  };
  try{
    const module=await import('./onboarding.ts?dom-fixture');
    store.setItem('rows','false');
    const flow=module.installOnboarding({navigate:page=>{activePage=page;}});
    assert.equal(flow.maybeStart(),true);
    assert.equal(store.getItem(TOUR_KEY),'shown');
    assert.equal(flow.maybeStart(),false);
    assert.equal(flow.replay(),false);
    assert.equal(activePage,'browse');
    assert.equal(get('wt-tour-next'),document.activeElement);
    get('wt-tour-next').onclick();
    assert.equal(activePage,'browse');
    get('wt-tour-next').onclick();
    assert.equal(activePage,'settings');
    get('wt-tour-back').onclick();
    assert.equal(activePage,'browse');
    get('wt-tour-back').onclick();
    for(let i=0;i<TOUR_STEPS.length;i++)get('wt-tour-next').onclick();
    assert.equal(store.getItem(TOUR_KEY),'done');
    assert.equal(activePage,'about');
    assert.equal(document.activeElement,launcher);
    assert.equal(document.body.children.length,0);
    assert.equal(flow.replay(),true);
    const dialog=document.querySelector('dialog[open]');
    dialog.dispatchEvent(new Event('cancel',{cancelable:true}));
    assert.equal(store.getItem(TOUR_KEY),'skipped');
    assert.equal(document.body.children.length,0);
    assert.equal(document.activeElement,launcher);
  }finally{
    Object.assign(globalThis,original);
  }
});
