export type Sound='start'|'done'|'error';
const patterns:Record<Sound,readonly (readonly [number,number,number])[]>={
  start:[[466,.00,.075]],
  done:[[523,.00,.10],[698,.07,.155]],
  error:[[350,.00,.105],[262,.075,.16]],
};
let context:AudioContext|undefined;
let latest=0;
export const soundPreference='download-sounds';
export function soundEnabled(){try{return localStorage.getItem(soundPreference)!=='off';}catch{return true;}}
export function setSoundEnabled(on:boolean){try{localStorage.setItem(soundPreference,on?'on':'off');}catch{/* preferences are optional */}}
export async function playSound(key:Sound){
  if(!soundEnabled()||typeof AudioContext==='undefined')return;
  try{
    if(performance.now()-latest<100&&key!=='done')return;
    if(!context||context.state==='closed')context=new AudioContext();
    if(context.state==='suspended')await context.resume();
    if(context.state!=='running')return;
    latest=performance.now();
    const base=context.currentTime+.012;
    for(const [hz,offset,duration] of patterns[key]){
      const t=base+offset,osc=context.createOscillator(),gain=context.createGain();
      osc.type='sine';osc.frequency.value=hz;
      gain.gain.setValueAtTime(.0001,t);
      gain.gain.exponentialRampToValueAtTime(.038,t+.013);
      gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
      osc.connect(gain);gain.connect(context.destination);
      osc.onended=()=>{osc.disconnect();gain.disconnect();};
      osc.start(t);osc.stop(t+duration+.01);
    }
  }catch{/* audio never interrupts downloads or installs */}
}
