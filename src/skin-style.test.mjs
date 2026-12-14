import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browseStyle,classifySkin,stylePageHasMatch } from './skin-style.ts';
const p=(title,description='',pbr_ready=false,tags)=>({title,description,pbr_ready,tags});
test('recognizes caption hashtags and named franchises in actual-style listings',()=>{
 assert.equal(classifySkin(p('AnglerfishUpdateH','(UPDATED!) Girls und Panzer #gup #fictional_skin #anime')),'anime');
 assert.equal(classifySkin(p('Custom M4','4K DDS',false,['#azur_lane'])),'anime');
 assert.equal(classifySkin(p('痛車風の塗装')),'anime');
 assert.equal(classifySkin(p('Tiger II','аниме камуфляж')),'anime');
});
test('does not turn vague, fictional or negated captions into positive matches',()=>{
 for(const item of [p('Winter camo','4K PBR. Enjoy!'),p('Non-historical camo'),p('What-if skin','Based on historical photographs'),p('Historical-inspired'),p('Normal skin','No anime, no logos')])assert.equal(classifySkin(item),'unknown');
 assert.equal(classifySkin(p('Camo','Based on a real-world livery, no anime')),'historical');
});
test('sorts historical first without changing the order within each group',()=>{
 const u=p('Winter'),a=p('Girls und Panzer'),h1=p('Historical Spitfire'),h2=p('Real-life livery');
 const posts=[u,h1,a,h2];
 assert.deepEqual(browseStyle(posts,'historical-first'),[h1,h2,u,a]);
 assert.deepEqual(browseStyle(posts,'historical-only'),[h1,h2]);
 assert.deepEqual(browseStyle(posts,'no-anime'),[u,h1,h2]);
 assert.deepEqual(browseStyle(posts,'anime-only'),[a]);
 assert.deepEqual(browseStyle(posts,'all'),posts);
});
test('lookahead checks real style matches and respects PBR',()=>{
 const h=p('Historical paint'),a=p('Anime', '', true),u=p('Generic camo','',true);
 assert.equal(stylePageHasMatch([a,u],'historical-first'),false);
 assert.equal(stylePageHasMatch([u,h],'historical-first'),true);
 assert.equal(stylePageHasMatch([u,h],'historical-only',true),false);
 assert.deepEqual(browseStyle([u,h,a],'anime-only',true),[a]);
});
