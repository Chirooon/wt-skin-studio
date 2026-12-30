export const REMOTE_PREVIEW_CACHE_LIMIT=96*1024*1024;
export const REMOTE_PREVIEW_CACHE_MS=120000;

export function canCacheRemotePreview(key:string,choices:number,byteLength:number){
  return Boolean(key)&&choices===1&&Number.isSafeInteger(byteLength)&&byteLength>12&&byteLength<=REMOTE_PREVIEW_CACHE_LIMIT;
}
