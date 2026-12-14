import {createSoundBurstGate, type Sound} from './sound-burst';
export type {Sound} from './sound-burst';

declare const __WT_LOCAL_SOUNDS__:boolean;
const soundPreference='download-sounds';
const clips:Record<Sound,HTMLAudioElement>={
  start:new Audio(__WT_LOCAL_SOUNDS__?'/sounds/studio-click.mp3':'/sounds/start.wav'),
  done:new Audio(__WT_LOCAL_SOUNDS__?'/sounds/studio-success.mp3':'/sounds/done.wav'),
  error:new Audio(__WT_LOCAL_SOUNDS__?'/sounds/studio-failed.mp3':'/sounds/error.wav'),
};
const gate=createSoundBurstGate();
let current:HTMLAudioElement|undefined;
let currentKey:Sound|undefined;

export function soundEnabled(){
  try{return localStorage.getItem(soundPreference)!=='off';}
  catch{return true;}
}

export function setSoundEnabled(on:boolean){
  if(!on)current?.pause();
  gate.reset();
  try{localStorage.setItem(soundPreference,on?'on':'off');}
  catch{/* preferences are optional */}
}

export async function playSound(key:Sound, preview=false){
  if(!soundEnabled())return;
  const active=current&&!current.paused&&!current.ended?currentKey:undefined;
  if(!preview&&!gate.allow(key,performance.now(),active))return;
  try{
    current?.pause();
    current=clips[key];currentKey=key;
    current.currentTime=0;
    await current.play();
  }catch{/* audio never interrupts downloads or installs */}
}
