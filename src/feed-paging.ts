export const autoFeedLimit=12;
export const autoFeedBatch=4;

export function shouldAutoPage(state:{hasMore:boolean; busy:boolean; paused:boolean; remaining:number; nearEnd:boolean; restrictive:boolean; visible:number}) {
  return state.hasMore&&!state.busy&&!state.paused&&state.remaining>0&&(state.nearEnd||state.restrictive&&state.visible<8);
}

export function createFeedRequestGate(
  delay=420,
  now=()=>performance.now(),
  sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms)),
) {
  let active:Promise<unknown>|undefined;
  let nextStart=0;
  return async function run<T>(current:()=>boolean,fetchPage:()=>Promise<T>):Promise<T|undefined> {
    while(current()){
      if(active){
        try{await active;}catch{}
        continue;
      }
      const wait=nextStart-now();
      if(wait>0){await sleep(wait);continue;}
      const request=Promise.resolve().then(()=>current()?fetchPage():undefined);
      active=request;
      try{return await request;}
      finally{active=undefined;nextStart=now()+delay;}
    }
  };
}
