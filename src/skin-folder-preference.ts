import {invoke} from '@tauri-apps/api/core';

const key='open-saved-skin-folder';
type SkinTarget='live'|'dev';

export function opensSavedSkinFolders(){
  try{return localStorage.getItem(key)==='1';}catch{return false;}
}
export function setOpensSavedSkinFolders(enabled:boolean){
  try{localStorage.setItem(key,enabled?'1':'0');}catch{}
}
export function openSkinFolder(name:string,target:SkinTarget):Promise<void>{
  return invoke<void>('show_skin_folder',{name,target});
}
export function openSkinFolderIfEnabled(name:string,target:SkinTarget):Promise<void>{
  return opensSavedSkinFolders()?openSkinFolder(name,target):Promise.resolve();
}