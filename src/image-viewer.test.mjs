import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import ts from 'typescript';

const source=readFileSync(new URL('./image-viewer.ts',import.meta.url),'utf8');
const {constrainImage,imageFit,initialImageView,zoomImage}=await import('data:text/javascript;base64,'+
  Buffer.from(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText).toString('base64'));

test('90-degree rotation refits a wide image inside the stage',()=>{
  const frame={width:800,height:450};
  const art={width:1600,height:800};
  assert.deepEqual(imageFit(frame,art,0),{width:800,height:400});
  assert.deepEqual(imageFit(frame,art,1),{width:450,height:225});
  assert.deepEqual(imageFit(frame,art,4),{width:800,height:400});
});

test('zoom retains the image point beneath the mouse and observes bounds',()=>{
  const start=initialImageView();
  assert.deepEqual(zoomImage(start,2,{x:60,y:-40}),{x:-60,y:40,zoom:2,turn:0});
  assert.equal(zoomImage(start,10).zoom,6);
  assert.deepEqual(zoomImage({...start,turn:1,x:80,y:70},0.1),{x:0,y:0,zoom:1,turn:1});
  assert.deepEqual(constrainImage({x:999,y:-999,zoom:2,turn:1},{width:800,height:450},{width:450,height:225}),
    {x:0,y:-225,zoom:2,turn:1});
});

test('Browse and Installed use one viewer, with both visible controls in its toolbar',()=>{
  const document=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const main=readFileSync(new URL('./main.ts',import.meta.url),'utf8');
  assert.match(document,/<dialog id="image-viewer"[\s\S]*?id="image-viewer-rotate"[\s\S]*?Rotate 90°[\s\S]*?id="image-viewer-stage"/);
  assert.match(main,/viewerGallery=gallery;[\s\S]*?showPreview\(imageViewer,origin\);[\s\S]*?changeViewerImage\(0\)/);
  assert.match(main,/showImageSource\(source,preview\.alt\|\|item\.title,zoom,inset\)/);
  assert.match(main,/setupImageViewer\(imageViewer,q\('image-viewer-stage'\)/);
});
