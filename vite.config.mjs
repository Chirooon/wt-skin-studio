import {copyFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {defineConfig} from 'vite';

const local=process.env.WT_STUDIO_LOCAL_SOUNDS==='1';
const files=['studio-click.mp3','studio-success.mp3','studio-failed.mp3'];

export default defineConfig({
  define:{__WT_LOCAL_SOUNDS__:JSON.stringify(local)},
  plugins:[{
    name:'studio-local-sounds',
    apply:'build',
    closeBundle(){
      if(!local)return;
      const out=resolve('dist','sounds');
      mkdirSync(out,{recursive:true});
      for(const name of files)copyFileSync(resolve('.build','local-sounds',name),resolve(out,name));
    }
  }]
});
