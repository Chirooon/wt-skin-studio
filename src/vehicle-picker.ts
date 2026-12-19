export type Vehicle={slug:string; name:string; country:string; vehicle_type:string; vehicle_class:string; skin_count:number; game_update?:string; live_indexed?:boolean};

export const nations:Record<string,string>={
  usa:'USA',germany:'Germany',ussr:'USSR',britain:'Great Britain',japan:'Japan',
  china:'China',italy:'Italy',france:'France',sweden:'Sweden',israel:'Israel'
};
export const vehicleCategories=[['','All types'],['aircraft','Aircraft'],['helicopter','Helicopters'],['tank','Ground'],['ship','Naval']] as const;
const classIcons:Record<string,string>={
  fighter:'fighter',bomber:'bomber',assault:'assault',naval_aircraft:'fighter',
  attack_helicopter:'attack_copter',utility_helicopter:'utility_copter',
  medium_tank:'tank_medium',light_tank:'tank_light',heavy_tank:'tank_heavy',tank_destroyer:'tank_destroyer',spaa:'tank_aa',
  destroyer:'destroyer',frigate:'frigate',battleship:'battleship',battlecruiser:'battlecruiser',
  light_cruiser:'light_cruiser',heavy_cruiser:'heavy_cruiser',torpedo_boat:'boat',gun_boat:'boat',
  submarine:'submarine',heavy_boat:'boat',armored_boat:'boat',naval_ferry_barge:'barge',barge:'barge',minelayer:'boat'
};
const typeIcons:Record<string,string>={aircraft:'fighter',helicopter:'attack_copter',tank:'tank_medium',ship:'destroyer'};
const wiki='https://wiki.warthunder.com/static/';
const own=(o:object,v:string)=>Object.hasOwn(o,v);
export const nationName=(id:string)=>own(nations,id)?nations[id]:id.replaceAll('_',' ');
export const flagUrl=(id:string)=>own(nations,id)?wiki+'country_svg/country_'+id+'.svg':'';
export function classUrl(type:string,role=''){
  const icon=own(classIcons,role)?classIcons[role]:own(typeIcons,type)?typeIcons[type]:'';
  return icon?wiki+'class_svg/icon_'+icon+'.svg':'';
}
export const artUrl=(slug:string)=>/^[a-z0-9][a-z0-9_.-]{0,139}$/.test(slug)?'https://static.encyclopedia.warthunder.com/slots/'+encodeURIComponent(slug)+'.png':'';
const compact=(v:string)=>v.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
export type VehicleSort = 'match' | 'br-asc' | 'br-desc' | 'skins' | 'name';
type VehicleFilters = {
  sort?: VehicleSort;
  ratings?: Readonly<Record<string, number>>;
  rating?: number;
  withSkins?: boolean;
};

// The Wiki encodes ratings in thirds above 1.0.
export const formatBattleRating = (index: number) => (1 + index / 3).toFixed(1);
export function vehicleRating(ratings: Readonly<Record<string, number>>, slug: string) {
  return own(ratings, slug) ? ratings[slug] : undefined;
}

export function filterVehicles(list:Vehicle[],query:string,type='',nation='',filters:VehicleFilters={}){
  const {sort = 'match', ratings = {}, rating, withSkins} = filters;
  const whole=compact(query);
  const tokens=query.trim().split(/\s+/).map(compact).filter(Boolean);
  return list.flatMap(v=>{
    if((type&&type!==v.vehicle_type)||(nation&&nation!==v.country))return [];
    const br = vehicleRating(ratings, v.slug);
    if ((rating !== undefined && br !== rating) || (withSkins && v.skin_count <= 0)) return [];
    const name=compact(v.name),slug=compact(v.slug);
    const fields=[name,slug,compact(nationName(v.country)),compact(v.country),compact(v.vehicle_type),compact(v.vehicle_class),'britain'===v.country?'uk':''];
    if(!tokens.every(token=>fields.some(f=>f.includes(token))))return [];
    const rank=!whole?0:whole===name?4:whole===slug?3:name.startsWith(whole)?2:slug.startsWith(whole)?1:0;
    return [{v,rank,br}];
  }).sort((a,b)=>{
    const byName = a.v.name.localeCompare(b.v.name);
    if (sort === 'name') return byName;
    if (sort === 'skins') return b.v.skin_count - a.v.skin_count || byName;
    if (sort === 'br-asc' || sort === 'br-desc') {
      if (a.br === undefined) return b.br === undefined ? byName : 1;
      if (b.br === undefined) return -1;
      return (sort === 'br-asc' ? a.br - b.br : b.br - a.br) || byName;
    }
    return b.rank-a.rank||Number(b.v.skin_count>0)-Number(a.v.skin_count>0)||byName;
  }).map(x=>x.v);
}
export function vehicleHistory(value:unknown,limit:number):Vehicle[]{
  if(!Array.isArray(value))return [];
  const seen=new Set<string>();
  return value.filter((v):v is Vehicle=>{
    if(!v||typeof v.slug!=='string'||!artUrl(v.slug)||seen.has(v.slug)||
       !['name','country','vehicle_type','vehicle_class'].every(k=>typeof v[k]==='string')||!Number.isFinite(v.skin_count))return false;
    seen.add(v.slug);return true;
  }).slice(0,limit);
}
export const recordVehicle=(items:Vehicle[],v:Vehicle,limit=8)=>[v,...items.filter(x=>x.slug!==v.slug)].slice(0,limit);
