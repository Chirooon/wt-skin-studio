export type Sound='start'|'done'|'error';
const quietGapMs:Record<Sound,number>={start:600,done:1500,error:1000};

// Leading-edge playback; each additional event keeps its burst open. A success
// sample already playing is never restarted by another success or a new download.
export function createSoundBurstGate(){
  const last=new Map<Sound,number>();
  return {
    allow(key:Sound, now:number, active?:Sound){
      const previous=last.get(key);
      last.set(key,now);
      if(previous!==undefined && now-previous<quietGapMs[key])return false;
      if(active===key || (key==='start' && (active==='done'||active==='error')))return false;
      return true;
    },
    reset(){last.clear();}
  };
}
