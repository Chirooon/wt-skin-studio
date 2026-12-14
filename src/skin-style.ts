export const styles=['all','no-anime','historical-first','historical-only','anime-only'] as const;
export type Style = typeof styles[number];
type Category = 'anime'|'historical'|'unknown';
export type StylePost = {title:string;description:string;tags?:readonly string[];pbr_ready?:boolean};
const anime=/(?<![\p{L}\p{N}])(?:anime|manga|itasha|azur\s*lane|girls\s*(?:und|and|&)\s*panzer|gup|arknights|blue\s*archive|genshin\s*impact|hololive|hatsune\s*miku|touhou|vocaloid|kancolle|honkai|uma\s*musume|gundam|evangelion|аниме|манга|ита[шс]а|アニメ|痛車|二次元)(?![\p{L}\p{N}])/u;
const animeEast=/(?:アニメ風|アニメ塗装|痛車|動漫|动画涂装|二次元|少女与战车|碧蓝航线)/u;
const historical=/(?<![\p{L}\p{N}])(?:historical(?:ly\s+accurate)?|historic\s+(?:livery|camouflage|paint\s*scheme)|real\s*(?:life|world)|(?:real|authentic|original)\s+(?:camouflage|camo|livery|paint\s*scheme)|(?:actual|authentic)\s+(?:markings|scheme)|(?:flown|operated|used)\s+by|historisch\p{L}*|real(?:e|er|es)\s+tarnung|историческ\p{L}*|реальн\p{L}*\s+(?:окраск\p{L}*|камуфляж\p{L}*))(?![\p{L}\p{N}])/u;
const historicalEast=/(?:史実|実在|历史涂装|历史迷彩|史實塗裝)/u;
const counter=/(?<![\p{L}\p{N}])(?:semi\s*historical|non\s*historical|unhistorical|not\s+(?:historical|realistic|real|accurate)|historically\s+inspired|historical\s+inspired|historical\s+(?:what\s+if|fiction)|fictional|fantasy|what\s*if|alternate\s+history|fiktiv\p{L}*|неисторическ\p{L}*|вымышленн\p{L}*)(?![\p{L}\p{N}])|(?:非史実|非历史|虚构)/u;
const animeCounter=/(?<![\p{L}\p{N}])(?:no|not|non|without|kein(?:e|en)?|ohne|не|без)\s+(?:an?\s+)?(?:anime|manga|itasha|аниме|манга)(?![\p{L}\p{N}])/gu;
const normalize=(value:string)=>value.slice(0,8000).normalize('NFKC').toLowerCase().replace(/[_\-‐‑–—]+/g,' ').replace(/https?:\/\/[^\s]+/g,' ');
const evidence=(post:StylePost)=>[post.title??'',post.description??'',...(post.tags??[])].map(normalize);
const cache=new WeakMap<StylePost,Category>();
export function classifySkin(post:StylePost):Category {
  const cached=cache.get(post); if(cached)return cached;
  const fields=evidence(post);
  const isAnime=fields.some(f=>anime.test(f.replace(animeCounter,' '))||animeEast.test(f));
  const result=isAnime?'anime':fields.some(f=>counter.test(f))?'unknown':
    fields.some(f=>historical.test(f)||historicalEast.test(f))?'historical':'unknown';
  cache.set(post,result);return result;
}
export function browseStyle<P extends StylePost>(posts:readonly P[],style:Style,pbr=false):P[] {
  const selected=posts.filter(post=>{
    if(pbr&&!post.pbr_ready)return false;
    if(style==='all'||style==='historical-first')return true;
    const c=classifySkin(post);
    return style==='no-anime'?c!=='anime':style==='anime-only'?c==='anime':c==='historical';
  });
  if(style!=='historical-first')return selected;
  return [...selected.filter(p=>classifySkin(p)==='historical'),...selected.filter(p=>classifySkin(p)!=='historical')];
}
export function stylePageHasMatch(posts:readonly StylePost[],style:Style,pbr=false):boolean {
  return browseStyle(posts,style==='historical-first'?'historical-only':style,pbr).length>0;
}
