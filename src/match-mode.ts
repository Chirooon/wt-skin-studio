export const matchPollInterval=1000;

export function createMatchGuard(){
  let active=false,ignored=false,confirmations=0,misses=0;
  return {
    observe(signal:boolean|null|undefined,online:boolean){
      if(signal===true){
        active=true;
        confirmations=0;
        misses=0;
      }else if(active){
        confirmations=signal===false?confirmations+1:0;
        misses=online?0:misses+1;
        if(confirmations>=3||misses>=3){
          active=false;
          ignored=false;
        }
      }
      return active&&!ignored;
    },
    ignore(){if(active)ignored=true;},
  };
}
