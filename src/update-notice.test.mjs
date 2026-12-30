import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';
const raw=readFileSync(new URL('./release-notes.ts',import.meta.url),'utf8');
const {code}=await transform(raw,{loader:'ts',format:'esm'});
const {setupReleaseNotes}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));

test('stable update stays visible after reading the notes, retries on failure and disappears when current',async t=>{
  class Element{
    dataset={};
    children=[];
    append(...items){this.children.push(...items);}
    replaceChildren(...items){this.children=items;}
    querySelector(){return null;}
    setAttribute(){}
    addEventListener(){}
    showModal(){this.open=true;}
    close(){this.open=false;}
    click(){this.onclick();}
  }
  const elements=new Map();
  function get(id){
    if(!elements.has(id))elements.set(id,new Element());
    return elements.get(id);
  }
  const store=new Map();
  globalThis.document={documentElement:{lang:'en'},createElement:()=>new Element(),getElementById:get,addEventListener(){}};
  globalThis.window={setInterval(){}};
  globalThis.localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;delete globalThis.window;delete globalThis.document;delete globalThis.localStorage;});
  let releases=[{tag_name:'v4.5.1'},{tag_name:'v4.6.0',prerelease:true}];
  globalThis.fetch=async()=>({ok:true,json:async()=>releases});
  const requests=[];
  const check=setupReleaseNotes({
    desktop:true,version:'4.5.1',translate:s=>s,open:async()=>{},
    install:async tag=>{requests.push(tag);throw Error('offline');},
  });
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  check();
  await flush();
  const notice=get('update-notice'),install=get('update-install');
  assert.equal(notice.hidden,true);
  releases.push({tag_name:'v4.5.10'});
  check();
  await flush();
  assert.equal(notice.hidden,false);
  assert.match(notice.textContent,/4\.5\.10/);
  notice.click();
  assert.ok(get('release-notes-dialog').open);
  assert.equal(get('update-panel').hidden,false);
  assert.equal(notice.hidden,false);
  assert.equal(requests.length,0);
  const started=install.onclick();
  assert.ok(install.disabled);
  await install.onclick();
  await started;
  assert.deepEqual(requests,['v4.5.10']);
  assert.equal(install.disabled,false);
  assert.match(get('update-message').textContent,/failed/);
  releases=[];
  check();
  await flush();
  assert.ok(notice.hidden&&get('update-panel').hidden);
});
