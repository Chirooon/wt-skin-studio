import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source=readFileSync(new URL('./cockpit-editor.ts',import.meta.url),'utf8');

test('cockpit adjustments are grouped by intent and advanced settings start collapsed',()=>{
  assert.match(source,/<fieldset class="ce-control-group">\s*<legend>Position<\/legend>\s*\$\{rangeMarkup\('size','rotate'\)\}/);
  assert.match(source,/<fieldset class="ce-control-group">\s*<legend>Image<\/legend>\s*\$\{rangeMarkup\('exposure','saturation'\)\}/);
  assert.match(source,/<details class="ce-advanced">\s*<summary>Advanced<\/summary>\s*<div class="ce-advanced-sliders">\$\{rangeMarkup\('opacity','vignette','feather','scratches','wear'\)\}/);
});

test('one slider definition controls both accessible values and every reset, including hidden adjustments',()=>{
  assert.match(source,/<input aria-label="\$\{label\}" type="range"/);
  assert.match(source,/data-ce="reset-photo" aria-label="Reset photo adjustments"/);
  assert.match(source,/resetPhoto\.onclick=\(\)=>\{\s*if\(!active\)return;\s*active\.frame='none';active\.values=photoDefaults\(\);dirty=true;selectLayer\(active\);/);
  assert.match(source,/for\(const \{id,value\} of ranges\)sliders\[id\]\.value=String\(layer\?\.values\[id\]\?\?value\)/);
  assert.match(source,/el\.setAttribute\('aria-valuetext',label\)/);
});
