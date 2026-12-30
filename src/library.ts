type Entry = {
  id:string; title:string; size:number; changedAt?:number; post?:string;
  cockpitAircraft?:string[];
  vehicles:{slug:string; name:string; country:string; vehicle_type:string; vehicle_class:string}[];
};

export function searchTerms(value:string) {
  return value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'')
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

export function matchesTerms(terms:string[],fields:(string|undefined)[]){
  if(!terms.length)return true;
  const haystack=fields.map(field=>searchTerms(field??'').join('')).join(' ');
  return terms.every(term=>haystack.includes(term));
}

export function libraryItems<T extends Entry>(items:T[],options:{
  query:string; kind:string; sort:string; current?:string; favorites:Set<string>;
  countryName:(id:string)=>string;
}):T[]{
  const terms=searchTerms(options.query);
  const result=items.filter(item=>{
    switch(options.kind){
      case 'current':
        if(!options.current||!(item.vehicles.some(v=>v.slug===options.current)||
          item.cockpitAircraft?.includes(options.current)))return false;
        break;
      case 'online': if(!item.post)return false;break;
      case 'local': if(item.post)return false;break;
      case 'cockpit': if(!item.cockpitAircraft?.length)return false;break;
      case 'saved': if(!item.post||!options.favorites.has(item.post))return false;break;
    }
    return !terms.length||matchesTerms(terms,[item.title,item.id,...item.cockpitAircraft??[],
      ...item.vehicles.flatMap(v=>[v.name,v.slug,v.country,options.countryName(v.country),v.vehicle_type,v.vehicle_class])]);
  });
  const byName=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
  const sign=options.sort==='oldest'?1:-1;
  return result.sort((a,b)=>{
    const difference=options.sort==='size'?b.size-a.size:options.sort==='name'?0:
      sign*((a.changedAt??0)-(b.changedAt??0));
    return difference||byName.compare(a.title,b.title)||byName.compare(a.id,b.id);
  });
}

// Never carry a hidden selection into a copy or removal.
export function retainVisible(selection:Set<string>,items:readonly {id:string}[]){
  const allowed=new Set(items.map(item=>item.id));
  for(const id of selection)if(!allowed.has(id))selection.delete(id);
}

export function selectRange(selection:Set<string>,ordered:string[],start:string|undefined,end:string,checked:boolean){
  const to=ordered.indexOf(end);
  if(to<0)return;
  const from=start?ordered.indexOf(start):-1;
  const anchor=from===-1?to:from;
  for(let i=Math.min(anchor,to);i<=Math.max(anchor,to);i++){
    if(checked)selection.add(ordered[i]);else selection.delete(ordered[i]);
  }
}
