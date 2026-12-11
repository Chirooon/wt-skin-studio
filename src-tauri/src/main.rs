#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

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
            let time = if matches!(cmd, "copy_skins" | "copy_selected_skins" | "import" | "download") { 3600 } else { 100 };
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
    if id.len() > 80 { return Err("Invalid request id".into()) }
    let bridge = Arc::clone(bridge.inner());
    tauri::async_runtime::spawn_blocking(move || bridge.send(&id, &cmd, args, None))
        .await.map_err(|e|e.to_string())?
}
#[tauri::command]
async fn request_progress(id: String, cmd: String, args: Value, on_event: Channel<Value>, bridge: State<'_, Arc<Bridge>>) -> Result<Value> {
    if id.len() > 80 { return Err("Invalid request id".into()) }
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
fn show_post(id:String,lang:String,app:tauri::AppHandle)->Result<()> {
    if id.is_empty() || id.len()>20 || !id.bytes().all(|c|c.is_ascii_digit()) ||
       lang.is_empty() || lang.len()>10 || !lang.bytes().all(|c|c.is_ascii_alphabetic()||c==b'-') {
        return Err("Invalid WT Live post".into())
    }
    app.opener().open_url(format!("https://live.warthunder.com/post/{id}/{lang}/"), None::<&str>).map_err(|e| e.to_string())
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Arc::new(Bridge::default()))
        .invoke_handler(tauri::generate_handler![request,request_progress,show_userskins,show_post])
        .run(tauri::generate_context!())
        .expect("error while running WT Skin Studio");
}
