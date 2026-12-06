"""Tauri's private stdio bridge for the original WT Skin Studio Python backend."""
import base64, json, os, re, shutil, stat, sys, tempfile, threading, time, zipfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import urlparse, urljoin
import requests
import legacy_core as old

STATE=Path(os.environ.get("LOCALAPPDATA") or Path.home())/"com.wtskinstudio.desktop"
LEGACY=old.settings_dir()
old.settings_dir=lambda: STATE
PRINT=threading.Lock()
CHANGE=threading.RLock()
CATALOG=threading.Lock()
CANCEL_LOCK=threading.Lock()
CANCEL={}
ARCHIVES={}
tls=threading.local()
catalog=old.VehicleCatalog()

def send(msg):
    with PRINT:
        print(json.dumps(msg,ensure_ascii=True,separators=(",",":")),flush=True)

def read(store,fallback):
    try:
        return json.loads(store.read_text(encoding="utf-8"))
    except (OSError,ValueError):
        return fallback

def save(file,data):
    STATE.mkdir(parents=True,exist_ok=True)
    file=STATE/file
    with tempfile.NamedTemporaryFile(mode="w",encoding="utf-8",dir=STATE,delete=False) as t:
        temp=Path(t.name)
        json.dump(data,t,ensure_ascii=False,indent=2)
    try:
        temp.replace(file)
    finally:
        temp.unlink(missing_ok=True)

def trusted(url):
    try:
        u=urlparse(url)
        return u.scheme=="https" and not u.username and not u.password and u.port in (None,443) and any(
            u.hostname==d or (u.hostname or "").endswith("."+d)
            for d in ("warthunder.com","gaijin.net","gaijinent.com","gaijincdn.com"))
    except (ValueError,TypeError):
        return False

def game_root(candidate=None):
    raw=candidate or read(STATE/"settings.json",{}).get("wt_dir") or read(LEGACY/"wt_skin_manager_settings.json",{}).get("wt_dir")
    p=Path(raw).expanduser() if raw else old.WarThunderPathDetector.detect()
    if not p or not p.is_dir():
        return None
    if p.name.lower()=="userskins":
        p=p.parent
    if not any((p/n).exists() for n in ("launcher.exe","aces.exe","win64/aces.exe","config.blk","UserSkins")):
        return None
    return p.resolve()

def skins_root(create=False,override=None):
    p=override or game_root()
    if not p:
        raise ValueError("Choose your War Thunder installation folder first.")
    p=p.resolve()
    target=p/"UserSkins"
    def validate():
        if target.is_symlink() or getattr(target,"is_junction",lambda:False)():
            raise ValueError("UserSkins must be a regular folder, not a link.")
        if target.exists() and (target.resolve().parent!=p or not target.is_dir()):
            raise ValueError("UserSkins is not a regular folder inside the game installation.")
    validate()
    if create and not target.is_dir():
        if not any((p/n).exists() for n in ("launcher.exe","aces.exe","win64/aces.exe","config.blk")):
            raise ValueError("UserSkins cannot be created until the game installation is verified.")
        try:
            target.mkdir(exist_ok=True)
        except PermissionError as e:
            raise ValueError("Windows denied access to create UserSkins in this game folder.") from e
        validate()
    return target

def game_settings(p):
    settings={"game":str(p) if p else "", "skins":""}
    if p:
        try:
            settings["skins"]=str(skins_root(create=True,override=p))
        except (ValueError,OSError) as exc:
            settings["userskinsError"]=str(exc)
    return settings

VEHICLE_ID=re.compile(r"[a-z0-9][a-z0-9_.-]{0,139}",re.ASCII)
MODEL_DIRS={"tankmodels","shipmodels","boatmodels","navalmodels","aircraftmodels","helicoptermodels","flightmodels"}

def vehicle_slug(value):
    """Normalize an ID or a known model path, never a placeholder or URL."""
    if not isinstance(value,str):
        return None
    parts=value.strip().lower().replace(chr(92),"/").split("/")
    if len(parts)>1 and (len(parts)!=2 or parts[0] not in MODEL_DIRS):
        return None
    slug=parts[-1].removesuffix(".blk")
    if slug in {"any","none","unknown","null","dummy","invalid","not available"}:
        return None
    return slug if VEHICLE_ID.fullmatch(slug) else None

def indicator_vehicle(data):
    if not isinstance(data,dict) or data.get("valid") is False:
        return None
    # Only the vehicle field is relevant; a nested instrument's type is not.
    for record in (data,data.get("state"),data.get("indicators")):
        if isinstance(record,dict) and record.get("valid") is not False:
            slug=vehicle_slug(record.get("type"))
            if slug:
                return slug
    return None

def hangar_slug(markup):
    match=re.search(r"""<li\b[^>]*\bid\s*=\s*["']?ind-type\b["']?[^>]*>\s*type\s*=\s*([^<>\s]+)""",markup,re.I)
    return vehicle_slug(match.group(1)) if match else None

def hangar():
    online=False
    with requests.Session() as s:
        s.trust_env=False
        for path in ("indicators",""):
            try:
                r=s.get("http://127.0.0.1:8111/"+path,timeout=1.5,allow_redirects=False)
                online=True
                if r.ok:
                    slug=indicator_vehicle(r.json()) if path else hangar_slug(r.text)
                    if slug:
                        return {"online":True,"slug":slug,"source":"indicators" if path else "web"}
            except (requests.RequestException,ValueError):
                continue
    return {"online":online,"slug":None,"source":None}

def get_catalog(force=False):
    with CATALOG:
        if force:
            old_cache=catalog._cache_path()
            if old_cache.exists() and old_cache.parent==STATE:
                old_cache.unlink()
            catalog._vehicles={}
            catalog.loaded=False
        if not catalog.loaded:
            catalog.load()
        vehicles=catalog.all_vehicles()
        if not vehicles:
            raise RuntimeError("WT Live vehicle catalog unavailable. Try again.")
        return [asdict(x) for x in vehicles]

def serialize_post(p):
    data={k:v for k,v in vars(p).items() if k!="raw_data"}
    images=[urljoin(old.WT_LIVE_BASE,i.get("src","")) for i in p.raw_data.get("images") or [] if isinstance(i,dict) and i.get("src")]
    data["images"]=[x for x in images if trusted(x)][:16]
    data["thumbnail_url"]=data["images"][0] if data["images"] else ""
    if not trusted(data["download_url"]):
        data["download_url"]=""
    return data

def feed(a):
    slug=str(a.get("slug") or "")
    vehicle=None
    if slug:
        if not re.fullmatch(r"[a-zA-Z0-9_.-]{1,140}",slug) or slug=="any":
            raise ValueError("Invalid vehicle.")
        v=next((x for x in get_catalog() if x["slug"]==slug),None)
        if not v:
            raise RuntimeError("WT Live does not recognize this vehicle. Pick it from the catalog.")
        vehicle=old.VehicleInfo(raw_id=slug,country=v["country"],vehicle_type=v["vehicle_type"],vehicle_class=v["vehicle_class"],is_known=True)
    page=max(0,min(1000,int(a.get("page",0))))
    sort=a.get("sort","created")
    if sort not in ("created","downloads","rating","comments"):
        sort="created"
    messages=[]
    posts=old.WTLiveClient(messages.append).fetch_posts(page,vehicle,str(a.get("query",""))[:150],sort)
    error=next((m for m in messages if "request failed" in m or "returned an error" in m or "response keys" in m),None)
    if error:
        raise RuntimeError(error)
    return {"posts":[{**serialize_post(x),"vehicle_slug":slug} for x in posts],"hasMore":len(posts)>=old.FEED_PAGE_SIZE}

def safe_entry(name):
    segs=name.replace(chr(92),"/").rstrip("/").split("/")
    for p in segs:
        if not p or p in (".","..") or p[-1] in ("."," ") or re.search(r'[<>:"|?*\x00-\x1f]',p):
            raise ValueError("Unsafe archive path.")
        if p.split(".")[0].upper() in {"CON","PRN","AUX","NUL",*(f"COM{i}" for i in range(1,10)),*(f"LPT{i}" for i in range(1,10))}:
            raise ValueError("Reserved Windows file name.")
    return segs

def check_zip(path):
    if path.stat().st_size>old.MAX_ZIP_SIZE:
        raise ValueError("Archive exceeds 2 GB.")
    with zipfile.ZipFile(path) as z:
        info=z.infolist()
        if len(info)>old.MAX_ZIP_FILES or sum(x.file_size for x in info)>old.MAX_ZIP_SIZE:
            raise ValueError("Archive exceeds installation limits.")
        kinds=set()
        seen=set()
        for x in info:
            name=safe_entry(x.filename)
            key="/".join(name).casefold()
            if key in seen or stat.S_ISLNK(x.external_attr>>16):
                raise ValueError("Duplicate path or symlink in archive.")
            seen.add(key)
            if not x.is_dir():
                kinds.add(Path(name[-1]).suffix.lower())
        if ".blk" not in kinds or not kinds.intersection({".dds",".tga",".png"}):
            raise ValueError("A skin needs a .blk and a DDS, TGA or PNG texture.")

def is_link(p):
    return p.is_symlink() or getattr(p,"is_junction",lambda:False)()

def manifest():
    return read(STATE/"manifest.json",read(LEGACY/"installed_skins.json",{}))

def entry_paths(root,names):
    out=[]
    for n in names:
        if not isinstance(n,str) or not n or n in (".","..") or Path(n).name!=n or any(c in n for c in "/\\:"):
            continue
        p=root/n
        if not is_link(p) and p.exists() and p.resolve().parent==root.resolve():
            out.append(p)
    return out

def activate(stage,root,result,post="",info=None):
    if not result.success:
        raise ValueError(result.message)
    entries=entry_paths(stage,result.installed_folders)
    if not entries:
        raise ValueError("No compatible skin was found.")
    old_manifest=manifest() if post else {}
    record=old_manifest.get(post) or []
    if isinstance(record,dict):
        record=record.get("folders") or []
    prior=[p for p in entry_paths(root,record if isinstance(record,list) else []) if p.is_dir()]
    moved=[]; created=[]
    backup=Path(tempfile.mkdtemp(prefix=".wtstudio-backup-",dir=root.parent)) if prior else None
    try:
        for p in prior:
            b=backup/p.name
            p.rename(b); moved.append((p,b))
        for p in entries:
            dest=old.unique_folder_path(root,p.name)
            p.rename(dest); created.append(dest)
        if post:
            previous=old_manifest.get(post)
            previous=previous if isinstance(previous,dict) else {}
            old_manifest[post]={**previous, **(info or {}), "folders":[p.name for p in created]}
            save("manifest.json",old_manifest)
    except Exception:
        for p in created:
            p.rename(stage/p.name)
        for p,b in reversed(moved):
            b.rename(p)
        raise
    return [p.name for p in created]

def import_paths(a,req):
    paths=[Path(p) for p in a.get("paths",[])]
    if not paths or len(paths)>old.MAX_ZIP_FILES or any(is_link(p) for p in paths):
        raise ValueError("Pick a skin ZIP, extracted folder or .blk and textures.")
    if a.get("folders_only") and any(not p.is_dir() for p in paths):
        raise ValueError("Unpack the ZIP first, then import the folder.")
    for p in paths:
        if p.is_file() and p.suffix.lower()==".zip":
            check_zip(p)
        elif p.is_dir():
            for count,child in enumerate(p.rglob("*"),1):
                if count>old.MAX_ZIP_FILES or is_link(child):
                    raise ValueError("Too many entries or a linked item in the imported folder.")
    with CHANGE:
        dest=skins_root(True)
        with tempfile.TemporaryDirectory(prefix=".wtstudio-stage-",dir=dest.parent) as tmp:
            stage=Path(tmp); ins=old.ZipSkinInstaller(stage)
            folders=[]; loose=[]
            for p in paths:
                if p.is_dir():
                    res=ins.install_directory(p)
                elif p.is_file() and p.suffix.lower()==".zip":
                    res=ins.install_zip(p,p.stem)
                else:
                    loose.append(p); continue
                if not res.success: raise ValueError(res.message)
                folders.extend(res.installed_folders)
            if loose:
                res=ins.install_loose_files(loose)
                if not res.success: raise ValueError(res.message)
                folders.extend(res.installed_folders)
            return activate(stage,dest,old.DownloadResult(True,"Installed",folders))

def download(a,req):
    url=str(a.get("url",""))
    if not trusted(url):
        raise ValueError("This download is not on an official WT Live host.")
    with CANCEL_LOCK:
        cancelled=CANCEL.setdefault(req,threading.Event())
    try:
        with tempfile.TemporaryDirectory(prefix="wtstudio-download-") as tmp, requests.Session() as session:
            path=Path(tmp)/"skin.zip"
            for _ in range(8):
                if not trusted(url): raise ValueError("Unexpected download redirect.")
                with session.get(url,headers={"User-Agent":"Mozilla/5.0"},stream=True,timeout=(8,25),allow_redirects=False) as r:
                    if r.is_redirect:
                        url=urljoin(url,r.headers["Location"]);continue
                    r.raise_for_status()
                    if "text/html" in r.headers.get("content-type",""):
                        raise ValueError("WT Live returned a page instead of the ZIP.")
                    total=int(r.headers.get("content-length",0));n=0;last=0
                    if total>old.MAX_ZIP_SIZE: raise ValueError("Archive exceeds 2 GB.")
                    with path.open("wb") as file:
                        for chunk in r.iter_content(65536):
                            if cancelled.is_set(): raise RuntimeError("Download cancelled.")
                            n+=len(chunk)
                            if n>old.MAX_ZIP_SIZE: raise ValueError("Archive exceeds 2 GB.")
                            file.write(chunk)
                            if time.monotonic()-last>.12:
                                send({"id":req,"event":{"stage":"Downloading","received":n,"total":total}})
                                last=time.monotonic()
                    break
            else:
                raise RuntimeError("Too many redirects.")
            if cancelled.is_set(): raise RuntimeError("Download cancelled.")
            send({"id":req,"event":{"stage":"Installing","received":0,"total":0}})
            check_zip(path)
            with CHANGE:
                dest=skins_root(True)
                with tempfile.TemporaryDirectory(prefix=".wtstudio-stage-",dir=dest.parent) as tmp2:
                    stage=Path(tmp2)
                    res=old.ZipSkinInstaller(stage).install_zip(path,str(a.get("title","Skin"))[:120])
                    post=str(a.get("post",""))
                    if not re.fullmatch(r"https://live\.warthunder\.com/post/\d+/[A-Za-z-]+/",post): post=""
                    info={}
                    title=str(a.get("title",""))[:200]
                    thumbnail=str(a.get("thumbnail",""))
                    vehicle=str(a.get("vehicle","")).lower()
                    if title: info["title"]=title
                    if trusted(thumbnail): info["thumbnail"]=thumbnail
                    if re.fullmatch(r"[a-z0-9][a-z0-9_.-]{0,139}",vehicle):info["vehicle"]=vehicle
                    return activate(stage,dest,res,post,info)
    finally:
        with CANCEL_LOCK:
            CANCEL.pop(req,None)

def installed_catalog():
    with CATALOG:
        if catalog.loaded:
            entries=catalog.all_vehicles()
        else:
            cached=read(catalog._cache_path(),{})
            local=old.VehicleCatalog()
            if isinstance(cached,dict) and cached:
                local._build(cached)
            entries=local.all_vehicles()
    return {entry.slug.lower():entry for entry in entries}

def installed_vehicle(path, vehicles):
    def identify(asset):
        name=asset.casefold().strip().split("/")[-1].rstrip("*")
        name=Path(name).stem
        while name:
            if name in vehicles:
                return vehicles[name]
            name=name.rpartition("_")[0]
        return None

    configs=path.rglob("*.blk") if path.is_dir() else (path,)
    matches={}
    for index, config in enumerate(configs):
        if index>=24: break
        if is_link(config) or (path.is_dir() and not config.resolve().is_relative_to(path.resolve())):continue
        assets=[]
        try:
            with config.open("rb") as f:
                contents=f.read(96*1024).decode("utf-8-sig",errors="replace")
            assets=re.findall(r'from\s*:\s*t\s*=\s*"([^"]+)"',contents)
        except OSError:
            pass
        for asset in [config.name,*assets]:
            match=identify(asset)
            if match:matches[match.slug]=match
    if not matches and path.is_dir():
        match=vehicles.get(path.name.casefold())
        if match:matches[match.slug]=match
    return list(matches.values())

def installed():
    try: dest=skins_root()
    except ValueError: return {"items":[],"manifest":{}}
    if not dest.is_dir(): return {"items":[],"manifest":{}}
    index={}; by_name={}
    for post,record in manifest().items():
        info=record if isinstance(record,dict) else {}
        names=info.get("folders",[]) if info else record
        if isinstance(names,list):
            kept=[p.name for p in entry_paths(dest,names)]
            if kept:index[post]=kept
            for name in kept:by_name[name]=(post,info)
    vehicles=installed_catalog()
    items=[]
    for p in sorted(dest.iterdir(),key=lambda x:x.name.casefold()):
        if is_link(p) or p.name.startswith("."):continue
        if p.is_dir() and any(p.rglob("*.blk")):
            item={"id":p.name,"title":p.name,"kind":"folder","size":old.dir_total_size(p)}
        elif p.is_file() and p.suffix.lower()==".blk":
            item={"id":p.name,"title":p.stem,"kind":"loose configuration","size":p.stat().st_size}
        else:
            continue
        post,info=by_name.get(p.name,("",{}))
        matches=installed_vehicle(p,vehicles)
        preferred=vehicles.get(info.get("vehicle",""))
        if preferred:
            matches=[preferred,*(v for v in matches if v.slug!=preferred.slug)]
        item["vehicles"]=[asdict(v) for v in matches]
        if post:item["post"]=post
        if info.get("title"):item["title"]=info["title"]
        if trusted(info.get("thumbnail")):item["thumbnail"]=info["thumbnail"]
        items.append(item)
    return {"items":items,"manifest":index}

class PostPreview(HTMLParser):
    def __init__(self):
        super().__init__()
        self.thumbnail=""
    def handle_starttag(self,tag,attrs):
        values=dict(attrs)
        if tag=="meta" and values.get("property")=="og:image":
            self.thumbnail=values.get("content") or ""

def installed_preview(a):
    post=a.get("post","")
    if not isinstance(post,str) or not re.fullmatch(r"https://live\.warthunder\.com/post/\d+/[A-Za-z-]+/",post):
        return ""
    if post not in manifest():return ""
    try:
        response=requests.get(post,timeout=(4,6),allow_redirects=False)
        if response.status_code!=200:return ""
        parser=PostPreview()
        parser.feed(response.text)
        if trusted(parser.thumbnail):return parser.thumbnail
    except requests.RequestException:
        pass
    return ""

def archive_skins(ids):
    with CHANGE:
        dest=skins_root()
        choices=entry_paths(dest,ids)
        if len(choices)!=len(ids):
            raise ValueError("An installed skin was not found. Scan again before removing it.")
        if any(not (p.is_dir() and any(p.rglob("*.blk")) or p.is_file() and p.suffix.lower()==".blk") for p in choices):
            raise ValueError("The selection includes an item that is not an installed skin.")
        back=Path(tempfile.mkdtemp(prefix=".wtstudio-backup-",dir=dest.parent))
        moved=[]
        try:
            for p in choices:
                p.rename(back/p.name)
                moved.append(p)
        except OSError:
            for p in reversed(moved):(back/p.name).rename(p)
            back.rmdir()
            raise
        ARCHIVES[back.name]=(dest,back,[p.name for p in choices])
        return {"token":back.name,"path":str(back)}

def restore_skins(token):
    with CHANGE:
        record=ARCHIVES.get(token)
        if not record:raise ValueError("This removal can no longer be undone.")
        dest,back,names=record
        if skins_root()!=dest or is_link(back):
            raise ValueError("The original skin folder is no longer available.")
        choices=entry_paths(back,names)
        if len(choices)!=len(names) or any((dest/name).exists() or is_link(dest/name) for name in names):
            raise ValueError("A skin already exists at the original location or a recovery copy is missing.")
        moved=[]
        try:
            for p in choices:
                p.rename(dest/p.name)
                moved.append(p)
        except OSError:
            for p in reversed(moved):(dest/p.name).rename(p)
            raise
        ARCHIVES.pop(token,None)
        try:back.rmdir()
        except OSError:pass
        return len(moved)

def vehicle_symbols():
    url="https://wiki.warthunder.com/fonts/symbols_skyquake.8298d7e5eee788d26016.ttf"
    try:
        with requests.get(url,timeout=(4,6),allow_redirects=False,stream=True) as response:
            if response.status_code!=200:return ""
            data=response.raw.read(32769,decode_content=True)
            if len(data)>32768 or not data.startswith(bytes((0,1,0,0))):return ""
            return base64.b64encode(data).decode("ascii")
    except (requests.RequestException,OSError):
        return ""

def run(cmd,a,req):
    if cmd=="ping":return {"runtime":"Original Python backend"}
    if cmd=="catalog":return get_catalog(bool(a.get("force")))
    if cmd=="hangar":return hangar()
    if cmd=="feed":return feed(a)
    if cmd=="settings":
        p=game_root()
        return {**game_settings(p),"favorites":read(STATE/"favorites.json",read(LEGACY/"favorites.json",[]))}
    if cmd=="set_game":
        raw=str(a.get("path","")); p=game_root(raw) if raw else old.WarThunderPathDetector.detect()
        if not p:raise ValueError("War Thunder was not found. Choose its installation folder.")
        resolved=p.resolve()
        settings=game_settings(resolved)
        save("settings.json",{"wt_dir":str(resolved)})
        return settings
    if cmd=="favorites":
        data=a.get("urls",[])
        save("favorites.json",[u for u in data[:3000] if isinstance(u,str) and u.startswith("https://live.warthunder.com/post/")])
        return True
    if cmd=="installed":return installed()
    if cmd=="installed_preview":return installed_preview(a)
    if cmd=="vehicle_symbols":return vehicle_symbols()
    if cmd=="archive":return archive_skins([a.get("id","")])["path"]
    if cmd=="archive_skins":
        ids=a.get("ids")
        if not isinstance(ids,list) or not ids or not all(isinstance(item,str) for item in ids):
            raise ValueError("Select at least one skin to remove.")
        return archive_skins(list(dict.fromkeys(ids)))
    if cmd=="restore_skins":return restore_skins(str(a.get("token","")))
    if cmd=="import":return import_paths(a,req)
    if cmd=="download":return download(a,req)
    if cmd=="cancel":
        with CANCEL_LOCK:
            event=CANCEL.get(a.get("id"))
            if event:event.set()
        return bool(event)
    if cmd=="folder":
        return str(skins_root(bool(a.get("create"))))
    if cmd=="diagnostics":
        v=hangar()
        try:
            s=requests.get(old.WT_LIVE_BASE,timeout=6); status=s.status_code
        except requests.RequestException:status=None
        return {"hangar":v,"wtLiveHttp":status,"game":str(game_root() or "")}
    raise ValueError("Unknown backend command.")

def call(req):
    rid=req.get("id")
    try:
        send({"id":rid,"result":run(req.get("cmd"),req.get("args") or {},rid)})
    except Exception as e:
        send({"id":rid,"error":str(e) or type(e).__name__})

if __name__=="__main__":
    with ThreadPoolExecutor(max_workers=8) as pool:
        for line in sys.stdin:
            try: req=json.loads(line)
            except ValueError: continue
            if req.get("cmd")=="quit":
                with CANCEL_LOCK:
                    for e in CANCEL.values():e.set()
                break
            pool.submit(call,req)
