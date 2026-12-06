export type Sound='start'|'done'|'error';

const soundPreference='download-sounds';
const clips:Record<Sound,HTMLAudioElement>={
  start:new Audio('/sounds/start.wav'),
  done:new Audio('/sounds/done.wav'),
  error:new Audio('/sounds/error.wav'),
};
let current:HTMLAudioElement|undefined;

export function soundEnabled(){
  try{return localStorage.getItem(soundPreference)!=='off';}
  catch{return true;}
}

export function setSoundEnabled(on:boolean){
  if(!on)current?.pause();
  try{localStorage.setItem(soundPreference,on?'on':'off');}
  catch{/* preferences are optional */}
}

export async function playSound(key:Sound){
  if(!soundEnabled())return;
  try{
    current?.pause();
    current=clips[key];
    current.currentTime=0;
    await current.play();
  }catch{/* audio never interrupts downloads or installs */}
}
