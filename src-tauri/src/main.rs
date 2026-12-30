#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod cockpit;
mod airframe;
mod cockpit_view;
mod cockpit_merge;
mod skin_folder;

use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;
use tauri::{ipc::Channel, State};
use tauri_plugin_opener::OpenerExt;

type Pending = Arc<Mutex<HashMap<String, mpsc::Sender<Value>>>>;
type Result<T> = std::result::Result<T, String>;

struct Worker {
    child: Child,
    input: ChildStdin,
    pending: Pending,
}
#[derive(Default)]
struct Bridge(Mutex<Option<Worker>>);

fn backend_path() -> Result<PathBuf> {
    let packaged = std::env::current_exe()
        .map_err(|e| e.to_string())?
        .with_file_name("wt-backend.exe");
    if packaged.is_file() {
        return Ok(packaged);
    }
    #[cfg(debug_assertions)]
    {
        let arch = if cfg!(target_arch = "aarch64") { "aarch64" } else { "x86_64" };
        let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join(format!("wt-backend-{arch}-pc-windows-msvc.exe"));
        if dev.is_file() {
            return Ok(dev);
        }
    }
    Err("The bundled Python backend was not found. Run the project build script.".into())
}
impl Worker {
    fn start() -> Result<Self> {
        let path = backend_path()?;
        let mut cmd = Command::new(path);
        cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }
        let mut child = cmd.spawn().map_err(|e| format!("Could not start backend: {e}"))?;
        let input = child.stdin.take().ok_or("Missing backend input")?;
        let output = child.stdout.take().ok_or("Missing backend output")?;
        let pending: Pending = Arc::default();
        let routes = Arc::clone(&pending);
        std::thread::spawn(move || {
            for line in BufReader::new(output).lines().map_while(|r| r.ok()) {
                let Ok(msg) = serde_json::from_str::<Value>(&line) else { continue };
                let Some(id) = msg["id"].as_str().map(str::to_owned) else { continue };
                let progress = msg.get("event").is_some();
                if let Ok(mut map) = routes.lock() {
                    if progress {
                        if let Some(tx) = map.get(&id) { let _ = tx.send(msg); }
                    } else if let Some(tx) = map.remove(&id) {
                        let _ = tx.send(msg);
                    }
                }
            }
            if let Ok(mut map) = routes.lock() {
                map.clear();
            }
        });
        Ok(Self { child, input, pending })
    }
}
impl Bridge {
    fn send(&self,id:&str,cmd:&str,args: Value, on_event:Option<Channel<Value>>) -> Result<Value> {
        let (tx, rx) = mpsc::channel();
        let pending;
        {
            let mut slot = self.0.lock().map_err(|_| "Backend is busy")?;
            let restart = slot.as_mut().map_or(true, |s| !matches!(s.child.try_wait(), Ok(None)));
            if restart { *slot = Some(Worker::start()?); }
            let w = slot.as_mut().ok_or("Backend unavailable")?;
            pending = Arc::clone(&w.pending);
            {
                let mut m = pending.lock().map_err(|_| "Backend queue unavailable")?;
                if m.contains_key(id) { return Err("Duplicate request".into()) }
                m.insert(id.to_owned(), tx);
            }
            let line = json!({"id":id,"cmd":cmd,"args":args}).to_string();
            if let Err(e) = writeln!(w.input, "{line}").and_then(|_| w.input.flush()) {
                if let Ok(mut m) = pending.lock() {m.remove(id);}
                return Err(format!("Backend communication failed: {e}"));
            }
        }
        loop {
            let time = if matches!(cmd, "copy_skins" | "copy_selected_skins" | "import" | "download" | "install_studio_update") { 3600 } else { 100 };
            match rx.recv_timeout(Duration::from_secs(time)) {
                Ok(msg) => {
                    if let Some(event) = msg.get("event") {
                        if let Some(ch) = &on_event { let _ = ch.send(event.clone()); }
                        continue;
                    }
                    if let Some(e) = msg["error"].as_str() { return Err(e.into()) }
                    return Ok(msg["result"].clone());
                }
                Err(e) => {
                    if let Ok(mut m) = pending.lock() {m.remove(id);}
                    return Err(format!("Backend stopped responding: {e}"));
                }
            }
        }
    }
}

#[tauri::command]
async fn request(id: String, cmd: String, args: Value, bridge: State<'_, Arc<Bridge>>) -> Result<Value> {
    if id.len() > 80 || cmd == "install_studio_update" { return Err("Invalid request id".into()) }
    let bridge = Arc::clone(bridge.inner());
    tauri::async_runtime::spawn_blocking(move || bridge.send(&id, &cmd, args, None))
        .await.map_err(|e|e.to_string())?
}
#[tauri::command]
async fn request_progress(id: String, cmd: String, args: Value, on_event: Channel<Value>, bridge: State<'_, Arc<Bridge>>) -> Result<Value> {
    if id.len() > 80 || cmd == "install_studio_update" { return Err("Invalid request id".into()) }
    let bridge = Arc::clone(bridge.inner());
    tauri::async_runtime::spawn_blocking(move || bridge.send(&id, &cmd, args, Some(on_event)))
        .await.map_err(|e|e.to_string())?
}
#[tauri::command]
async fn show_userskins(id:String, target:String, bridge:State<'_,Arc<Bridge>>, app:tauri::AppHandle) -> Result<()> {
    let b=Arc::clone(bridge.inner());
    let path=tauri::async_runtime::spawn_blocking(move || b.send(&id,"folder",json!({"create":true,"target":target}),None)).await.map_err(|e|e.to_string())??;
    app.opener().open_path(path.as_str().ok_or("No UserSkins folder")?,None::<&str>).map_err(|e| e.to_string())
}
#[tauri::command]
async fn show_skin_folder(name:String,target:String,bridge:State<'_,Arc<Bridge>>,app:tauri::AppHandle)->Result<()> {
    if !matches!(target.as_str(),"live"|"dev"){return Err("Choose a valid War Thunder installation.".into());}
    if !skin_folder::valid_name(&name){return Err("Invalid skin folder name.".into());}
    let b=Arc::clone(bridge.inner());
    let path=tauri::async_runtime::spawn_blocking(move || {
        let nonce=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e|e.to_string())?.as_nanos();
        let root=b.send(&format!("skin-folder-{nonce}"),"folder",json!({"create":false,"target":target}),None)?;
        skin_folder::resolve(std::path::Path::new(root.as_str().ok_or("No UserSkins folder.")?),&name)
    }).await.map_err(|e|e.to_string())??;
    app.opener().open_path(path.to_string_lossy().as_ref(),None::<&str>).map_err(|e|e.to_string())
}
#[tauri::command]
async fn create_cockpit_template(id:String, slug:String, target:Option<String>, bridge:State<'_,Arc<Bridge>>) -> Result<cockpit::Template> {
    if id.len()>80 {return Err("Invalid request id".into());}
    let b=Arc::clone(bridge.inner());
    let result=tauri::async_runtime::spawn_blocking(move || {
        let (game,skins)=if let Some(target)=target {
            if !matches!(target.as_str(),"live"|"dev"){return Err("Choose a valid War Thunder installation.".into());}
            let root=b.send(&format!("{id}-folder"),"folder",json!({"create":false,"target":target}),None)?;
            let skins=PathBuf::from(root.as_str().ok_or("No UserSkins folder.")?);
            let game=skins.parent().ok_or("Choose your game installation in Settings first.")?.to_owned();
            (game,skins)
        }else{
            let settings=b.send(&format!("{id}-settings"),"settings",json!({}),None)?;
            let game=settings["game"].as_str().filter(|s|!s.is_empty()).ok_or("Choose your game installation in Settings first.")?;
            let skins=settings["skins"].as_str().filter(|s|!s.is_empty())
                .ok_or_else(||settings["userskinsError"].as_str().unwrap_or("No UserSkins folder").to_owned())?;
            (PathBuf::from(game),PathBuf::from(skins))
        };
        // Texture decompressors can need more stack than the async worker pool provides.
        std::thread::Builder::new().name("cockpit-export".into()).stack_size(16 * 1024 * 1024)
            .spawn(move || cockpit::create(&game,&skins,&slug)).map_err(|e|e.to_string())?
            .join().map_err(|_|"The cockpit exporter could not decode this stock texture.")?
    }).await.map_err(|e|e.to_string())??;
    Ok(result)
}
#[tauri::command]
fn open_hangar_page(app:tauri::AppHandle)->Result<()> {
    app.opener().open_url("http://127.0.0.1:8111/",None::<&str>).map_err(|e|e.to_string())
}

#[tauri::command]
async fn aircraft_preview(id:String, slug:String, folder:Option<String>, target:String, previous:Option<[u32;2]>, bridge:State<'_,Arc<Bridge>>) -> Result<tauri::ipc::Response>{
    if id.len()>80||!cockpit::valid_slug(&slug)||!matches!(target.as_str(),"live"|"dev"){return Err("Invalid aircraft request.".into())}
    let b=Arc::clone(bridge.inner());
    let bytes=tauri::async_runtime::spawn_blocking(move||{
        let path=b.send(&id,"folder",json!({"create":false,"target":target}),None)?;
        let root=PathBuf::from(path.as_str().ok_or("Choose the game folder in Settings.")?);
        std::thread::Builder::new().name("aircraft-preview".into()).stack_size(16*1024*1024)
            .spawn(move||airframe::preview(&root,&slug,folder.as_deref(),previous))
            .map_err(|e|e.to_string())?.join().map_err(|_|"Aircraft preview failed.")?
    }).await.map_err(|e|e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
fn show_post(id:String,lang:String,app:tauri::AppHandle)->Result<()> {
    if id.is_empty() || id.len()>20 || !id.bytes().all(|c|c.is_ascii_digit()) ||
       lang.is_empty() || lang.len()>10 || !lang.bytes().all(|c|c.is_ascii_alphabetic()||c==b'-') {
        return Err("Invalid WT Live post".into())
    }
    app.opener().open_url(format!("https://live.warthunder.com/post/{id}/{lang}/"), None::<&str>).map_err(|e| e.to_string())
}
#[tauri::command]
fn open_project_page(page:String, tag:Option<String>, app:tauri::AppHandle)->Result<()> {
    let base="https://github.com/Chirooon/wt-skin-studio";
    let url=match (page.as_str(),tag.as_deref()) {
        ("project",None)=>base.to_owned(),
        ("releases",None)=>format!("{base}/releases"),
        ("version",Some(value))=>{
            let Some(number)=value.strip_prefix('v') else {return Err("Invalid release version.".into());};
            let parts:Vec<_>=number.split('.').collect();
            if parts.len()!=3 || parts.iter().any(|part|part.is_empty()||part.len()>5||!part.bytes().all(|c|c.is_ascii_digit())){
                return Err("Invalid release version.".into());
            }
            format!("{base}/releases/tag/{value}")
        }
        _=>return Err("Unknown project page.".into()),
    };
    app.opener().open_url(url,None::<&str>).map_err(|e|e.to_string())
}
#[tauri::command]
async fn open_cockpit_preview(id:String, slug:String, on_progress:tauri::ipc::Channel<u8>, bridge:State<'_,Arc<Bridge>>) -> Result<tauri::ipc::Response> {
    if id.len()>80 || !cockpit::valid_slug(&slug) {return Err("Select a valid aircraft first.".into());}
    let b=Arc::clone(bridge.inner());
    let bytes=tauri::async_runtime::spawn_blocking(move || {
        let path=b.send(&id,"folder",json!({"create":false,"target":"live"}),None)?;
        let game=std::path::Path::new(path.as_str().ok_or("Live game not found.")?)
            .parent().ok_or("Live game not found.")?.to_owned();
        let _ = on_progress.send(2);
        std::thread::Builder::new().name("cockpit-preview".into()).stack_size(16*1024*1024)
            .spawn(move || cockpit_view::preview(&game,&slug).map_err(|e|e.to_string()))
            .map_err(|e|e.to_string())?.join().map_err(|_|"The Live cockpit model could not be decoded.")?
    }).await.map_err(|e|e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}
#[tauri::command]
async fn save_cockpit_photo(request:tauri::ipc::Request<'_>, bridge:State<'_,Arc<Bridge>>) -> Result<cockpit::Template> {
    let headers=request.headers();
    let get=|key:&str| headers.get(key).and_then(|v|v.to_str().ok()).ok_or_else(||format!("Missing {key}"));
    let number=|key:&str| get(key)?.parse::<u32>().map_err(|_|format!("Invalid {key}"));
    let exterior=headers.get("x-exterior-folder").map(|v|v.to_str().map_err(|_|"Malformed skin folder header.".to_string()).and_then(decode_cockpit_folder)).transpose()?;
    let slug=get("x-aircraft")?.to_owned();
    let asset=get("x-stock-texture")?.to_owned();
    if !cockpit::valid_slug(&slug) || !cockpit::valid_slug(&asset){return Err("Invalid aircraft or texture.".into());}
    let sw=number("x-stock-width")?;let sh=number("x-stock-height")?;
    let x=number("x-patch-x")?;let y=number("x-patch-y")?;
    let width=number("x-patch-width")?;let height=number("x-patch-height")?;
    let tauri::ipc::InvokeBody::Raw(raw)=request.body() else{return Err("Missing photo pixel data.".into());};
    if sw>8192||sh>8192||x>=sw||y>=sh||width==0||height==0||width>sw-x||height>sh-y ||
       raw.len()!=(width as usize)*(height as usize)*4 || raw.len()>64*1024*1024 {
        return Err("The projected photo data is too large or outside the texture.".into());
    }
    let mask=cockpit::Mask{asset,stock_width:sw,stock_height:sh,x,y,width,height,rgba:raw.to_vec()};
    let b=Arc::clone(bridge.inner());
    let result=tauri::async_runtime::spawn_blocking(move || {
        let nonce=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e|e.to_string())?.as_nanos();
        let path=b.send(&format!("cockpit-save-{nonce}"),"folder",json!({"create":false,"target":"live"}),None)?;
        let skins=PathBuf::from(path.as_str().ok_or("Live UserSkins not found.")?);
        let game=skins.parent().ok_or("Live game not found.")?.to_owned();
        std::thread::Builder::new().name("cockpit-photo-export".into()).stack_size(16*1024*1024)
            .spawn(move || match exterior {
                Some(folder)=>cockpit_merge::save_edit(&game,&skins,&folder,&slug,mask),
                None=>cockpit::save_photo(&game,&skins,&slug,mask)
            })
            .map_err(|e|e.to_string())?.join().map_err(|_|"The edited cockpit could not be saved.")?
    }).await.map_err(|e|e.to_string())??;
    Ok(result)
}
fn decode_cockpit_folder(raw:&str)->Result<String>{
    if raw.len()>6144{return Err("Skin folder name is too long.".into());}
    let mut out=Vec::with_capacity(raw.len());let mut b=raw.as_bytes().iter();
    while let Some(&v)=b.next(){
        if v==b'%' {
            let a=b.next().and_then(|v|char::from(*v).to_digit(16)).ok_or("Malformed folder encoding.")?;
            let z=b.next().and_then(|v|char::from(*v).to_digit(16)).ok_or("Malformed folder encoding.")?;
            out.push((a*16+z) as u8);
        }else{out.push(v);}
    }
    String::from_utf8(out).map_err(|_|"Malformed folder encoding.".into())
}
#[tauri::command]
async fn inspect_skin_cockpit(folder:String,slug:Option<String>,bridge:State<'_,Arc<Bridge>>)->Result<cockpit_merge::EditInfo>{
    let b=Arc::clone(bridge.inner());
    tauri::async_runtime::spawn_blocking(move || cockpit_merge::edit_info(&cockpit_merge_root(&b)?,&folder,slug.as_deref())).await.map_err(|e|e.to_string())?
}
#[tauri::command]
async fn read_skin_cockpit_texture(folder:String,slug:String,asset:String,bridge:State<'_,Arc<Bridge>>)->Result<tauri::ipc::Response>{
    let b=Arc::clone(bridge.inner());
    let data=tauri::async_runtime::spawn_blocking(move || cockpit_merge::edit_png(&cockpit_merge_root(&b)?,&folder,&slug,&asset)).await.map_err(|e|e.to_string())??;
    Ok(tauri::ipc::Response::new(data))
}
#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase")]
struct ProjectLayout {asset:String,stock_width:u32,stock_height:u32,x:u32,y:u32,width:u32,height:u32}

#[tauri::command]
async fn read_cockpit_project(folder:String,slug:String,bridge:State<'_,Arc<Bridge>>)->Result<tauri::ipc::Response>{
    let b=Arc::clone(bridge.inner());
    let data=tauri::async_runtime::spawn_blocking(move || cockpit_merge::read_project(&cockpit_merge_root(&b)?,&folder,&slug)).await.map_err(|e|e.to_string())??;
    Ok(tauri::ipc::Response::new(data))
}

#[tauri::command]
async fn save_cockpit_project(request:tauri::ipc::Request<'_>,bridge:State<'_,Arc<Bridge>>)->Result<cockpit::Template>{
    let headers=request.headers();
    let get=|key:&str| headers.get(key).and_then(|v|v.to_str().ok()).ok_or_else(||format!("Missing {key}"));
    let slug=get("x-aircraft")?.to_owned();
    let mode=get("x-cockpit-mode")?.to_owned();
    let folder=headers.get("x-exterior-folder").map(|v|v.to_str().map_err(|_|"Malformed skin folder header.".to_string()).and_then(decode_cockpit_folder)).transpose()?;
    let layout=get("x-project-layout")?;
    if layout.len()>16000{return Err("Too many placement regions.".into());}
    let layout:Vec<ProjectLayout>=serde_json::from_str(layout).map_err(|e|e.to_string())?;
    if layout.len()>96{return Err("Too many cockpit placements.".into());}
    let tauri::ipc::InvokeBody::Raw(raw)=request.body() else{return Err("Missing cockpit project data.".into());};
    if raw.len()>192*1024*1024{return Err("Cockpit project data is too large.".into());}
    let mut offset=0usize;
    let mut masks=Vec::new();
    for l in layout{
        if !cockpit::valid_slug(&l.asset)||l.stock_width>8192||l.stock_height>8192||l.x>=l.stock_width||l.y>=l.stock_height||
            l.width==0||l.height==0||l.width>l.stock_width-l.x||l.height>l.stock_height-l.y{
            return Err("Invalid projected cockpit region.".into());
        }
        let limit=offset+(l.width as usize)*(l.height as usize)*4;
        let rgba=raw.get(offset..limit).ok_or("Truncated cockpit preview data.")?.to_vec();
        offset=limit;
        masks.push(cockpit::Mask{asset:l.asset,stock_width:l.stock_width,stock_height:l.stock_height,x:l.x,y:l.y,width:l.width,height:l.height,rgba});
    }
    let project=raw[offset..].to_vec();
    let b=Arc::clone(bridge.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let skins=cockpit_merge_root(&b)?;
        let game=skins.parent().ok_or("Live game not found.")?.to_owned();
        std::thread::Builder::new().name("cockpit-project-save".into()).stack_size(16*1024*1024)
            .spawn(move || cockpit_merge::save_project(&game,&skins,folder.as_deref(),&slug,&mode,masks,project))
            .map_err(|e|e.to_string())?.join().map_err(|_|"The edited cockpit could not be saved.")?
    }).await.map_err(|e|e.to_string())?
}
fn cockpit_merge_root(b:&Bridge)->Result<PathBuf>{
    let nonce=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e|e.to_string())?.as_nanos();
    let value=b.send(&format!("cockpit-merge-{nonce}"),"folder",json!({"create":false,"target":"live"}),None)?;
    value.as_str().map(PathBuf::from).ok_or_else(||"Live UserSkins not found.".into())
}
#[tauri::command]
async fn list_cockpit_merge_options(bridge:State<'_,Arc<Bridge>>)->Result<cockpit_merge::Options>{
    let b=Arc::clone(bridge.inner());
    tauri::async_runtime::spawn_blocking(move || cockpit_merge::options(&cockpit_merge_root(&b)?)).await.map_err(|e|e.to_string())?
}
#[tauri::command]
async fn merge_cockpit_skin(cockpit_id:String,exterior_id:String,bridge:State<'_,Arc<Bridge>>)->Result<cockpit_merge::Merged>{
    let b=Arc::clone(bridge.inner());
    tauri::async_runtime::spawn_blocking(move || cockpit_merge::merge(&cockpit_merge_root(&b)?,&cockpit_id,&exterior_id)).await.map_err(|e|e.to_string())?
}
#[tauri::command]
async fn install_studio_update(tag: String, bridge: State<'_, Arc<Bridge>>, app: tauri::AppHandle) -> Result<()> {
    let backend = Arc::clone(bridge.inner());
    let args = json!({"tag":tag, "current":env!("CARGO_PKG_VERSION")});
    tauri::async_runtime::spawn_blocking(move || {
        backend.send("studio-update", "install_studio_update", args, None)
    }).await.map_err(|e| e.to_string())??;
    app.exit(0);
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Arc::new(Bridge::default()))
        .invoke_handler(tauri::generate_handler![install_studio_update,request,request_progress,aircraft_preview,open_hangar_page,show_userskins,show_skin_folder,show_post,open_project_page,create_cockpit_template,open_cockpit_preview,save_cockpit_photo,list_cockpit_merge_options,merge_cockpit_skin,inspect_skin_cockpit,read_skin_cockpit_texture,read_cockpit_project,save_cockpit_project])
        .run(tauri::generate_context!())
        .expect("error while running TarmacWT");
}
