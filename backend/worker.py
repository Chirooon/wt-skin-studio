"""Tauri's private stdio bridge for the original WT Skin Studio Python backend."""
import base64, errno, json, os, re, shutil, stat, sys, tempfile, threading, time, zipfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import urlparse, urljoin
import requests
from studio_update import install_update
import legacy_core as old
from skin_copy import copy_skin_folder, copy_skin_folders
from skin_names import skin_folder_name
from vehicle_update import UPDATE_NAME, VEHICLES

STATE=Path(os.environ.get("LOCALAPPDATA") or Path.home())/"com.wtskinstudio.desktop"
LEGACY=old.settings_dir()
old.settings_dir=lambda: STATE
PRINT=threading.Lock()
CHANGE=threading.RLock()
CATALOG=threading.Lock()
CANCEL_LOCK=threading.Lock()
CANCEL={}
COCKPIT_STAGES={}
tls=threading.local()
catalog=old.VehicleCatalog()

def scalar_text(value):
    if re.search(r"[\ud800-\udfff]",value):
        return value.encode("utf-16-le","surrogatepass").decode("utf-16-le","replace")
    return value

def clean_json(value):
    if isinstance(value,str):
        return scalar_text(value)
    if isinstance(value,dict):
        return {scalar_text(k) if isinstance(k,str) else k:clean_json(v) for k,v in value.items()}
    if isinstance(value,(tuple,list)):
        return [clean_json(v) for v in value]
    return value

def send(msg):
    with PRINT:
        print(json.dumps(clean_json(msg),ensure_ascii=True,separators=(",",":")),flush=True)

def read(store,fallback):
    try:
        return json.loads(store.read_text(encoding="utf-8"))
    except (OSError,ValueError):
        return fallback

def save(file,data):
    STATE.mkdir(parents=True,exist_ok=True)
    file=STATE/file
    temp=None
    try:
        with tempfile.NamedTemporaryFile(mode="w",encoding="utf-8",dir=STATE,delete=False) as t:
            temp=Path(t.name)
            json.dump(clean_json(data),t,ensure_ascii=False,indent=2)
        temp.replace(file)
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)

def trusted(url):
    try:
        u=urlparse(url)
        return u.scheme=="https" and not u.username and not u.password and u.port in (None,443) and any(
            u.hostname==d or (u.hostname or "").endswith("."+d)
            for d in ("warthunder.com","gaijin.net","gaijinent.com","gaijincdn.com"))
    except (ValueError,TypeError):
        return False

INSTALL_TARGETS={"live":"Live","dev":"Dev"}

def is_dev_path(path):
    if not path:
        return False
    p=Path(path)
    if p.name.casefold()=="userskins":
        p=p.parent
    name=re.sub(r"[^a-z0-9]","",p.name.casefold())
    return name in {"warthunderdev","warthunderdevserver","warthunderdevelopment","wtdev","wtdevserver"}

def legacy_game(config):
    return config.get("wt_dir") or read(LEGACY/"wt_skin_manager_settings.json",{}).get("wt_dir")

def saved_games():
    config=read(STATE/"settings.json",{})
    prior=legacy_game(config)
    paths=config.get("game_paths")
    if not isinstance(paths,dict):
        paths={"dev" if is_dev_path(prior) else "live":str(prior)} if prior else {}
    target=config.get("install_target","live")
    return (target if target in INSTALL_TARGETS else "live"), paths, prior

def install_target(args=None):
    target=(args or {}).get("target")
    if target is None:
        return saved_games()[0]
    if target not in INSTALL_TARGETS:
        raise ValueError("Invalid installation target.")
    return target

def validate_game(raw):
    if not raw:
        return None
    p=Path(raw).expanduser()
    if p.name.casefold()=="userskins":
        p=p.parent
    if not p.is_dir() or not any((p/n).is_file() for n in ("launcher.exe","aces.exe","win64/aces.exe","config.blk")):
        return None
    return p.resolve()

def fixed_windows_drives():
    if os.name!="nt" or not hasattr(os,"listdrives"):
        return []
    import ctypes
    get_type=ctypes.windll.kernel32.GetDriveTypeW
    get_type.argtypes=[ctypes.c_wchar_p]
    # Do not probe network or removable drives.
    return [Path(d) for d in os.listdrives() if get_type(d)==3]

def steam_live_folder(path):
    if not path:
        return False
    return (path.name.casefold()=="war thunder" and path.parent.name.casefold()=="common"
            and path.parent.parent.name.casefold()=="steamapps")

def detect_game(target):
    steam=old.WarThunderPathDetector.find_steam_libraries()
    drives=fixed_windows_drives()
    if target=="live":
        extra=[drive/name for drive in drives for name in ("SteamLibrary","Steam")]
        program_x86=os.environ.get("PROGRAMFILES(X86)")
        if program_x86:
            extra.append(Path(program_x86)/"Steam")
        steam.extend(lib for lib in extra if (lib/"steamapps"/"appmanifest_236390.acf").is_file())
        candidates=[*(lib/"steamapps"/"common"/"War Thunder" for lib in dict.fromkeys(steam)),*old.COMMON_WT_PATHS]
    else:
        names=("WarThunderDev","War Thunder Dev","War Thunder Dev Server")
        bases=[Path(os.environ["LOCALAPPDATA"])] if os.environ.get("LOCALAPPDATA") else []
        # A standalone Dev launcher can reside on a separate Windows drive.
        bases.extend(d/"Users"/Path.home().name/"AppData"/"Local" for d in drives)
        for var in ("PROGRAMFILES","PROGRAMFILES(X86)"):
            if os.environ.get(var):
                bases.append(Path(os.environ[var]))
        bases.extend(d/"Games" for d in drives)
        bases.extend(lib/"steamapps"/"common" for lib in steam)
        candidates=[base/name for base in dict.fromkeys(bases) for name in names]
    for candidate in candidates:
        try:
            path=validate_game(candidate)
        except OSError:
            continue
        if path and is_dev_path(path)==(target=="dev"):
            return path
    return None

def game_root(target=None):
    selected,paths,_=saved_games()
    target=target or selected
    raw=paths.get(target)
    if not raw:
        return detect_game(target)
    path=validate_game(raw)
    if (target=="live" and is_dev_path(path)) or (target=="dev" and steam_live_folder(path)):
        return None
    return path

def skins_root(create=False,override=None,target=None):
    target=target or install_target()
    p=override or game_root(target)
    if not p:
        raise ValueError(f"Choose your War Thunder {INSTALL_TARGETS[target]} installation folder first.")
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

def game_settings(p,target):
    settings={"game":str(p) if p else "", "skins":"","target":target}
    if p:
        try:
            settings["skins"]=str(skins_root(create=True,override=p,target=target))
        except (ValueError,OSError) as exc:
            settings["userskinsError"]=str(exc)
    return settings

def other_target(target):
    return "dev" if target=="live" else "live"

def mirror_enabled():
    return read(STATE/"settings.json",{}).get("mirror_installs") is True

def all_game_settings(target):
    roots={key:game_root(key) for key in INSTALL_TARGETS}
    available={key:root is not None for key,root in roots.items()}
    if roots["live"] and roots["live"]==roots["dev"]:
        available["dev"]=False
    return {**game_settings(roots[target],target),
            "available":available,"mirrorEnabled":mirror_enabled()}

def remember_settings(patch):
    cfg=read(STATE/"settings.json",{})
    save("settings.json",{**cfg,**patch})

def copy_destination(source_root,target,create=False):
    opposite=other_target(target)
    result=skins_root(create=False,target=opposite)
    if os.path.normcase(str(result.resolve()))==os.path.normcase(str(source_root.resolve())):
        raise ValueError("Live and Dev must use different UserSkins folders.")
    if create:
        return skins_root(create=True,target=opposite)
    return result

def mirror_snapshot(root,target):
    if not mirror_enabled(): return False,None
    try:
        return True,copy_destination(root,target)
    except (ValueError,OSError):
        return True,None

def merge_copy_manifest(source_target,destination_target,names,destination_root):
    good={name.casefold() for name in names}
    if not good: return
    target_data=manifest(destination_target)
    for post,entry in manifest(source_target).items():
        info=entry if isinstance(entry,dict) else {}
        source_names=entry.get("folders",[]) if isinstance(entry,dict) else entry
        if not isinstance(source_names,list): continue
        additions=[name for name in source_names if isinstance(name,str) and name.casefold() in good]
        if not additions: continue
        previous=target_data.get(post) or []
        previous_names=previous.get("folders",[]) if isinstance(previous,dict) else previous
        prior=[path.name for path in entry_paths(destination_root,previous_names if isinstance(previous_names,list) else [])]
        fields=previous if isinstance(previous,dict) else {}
        variant_map={}
        for source,allowed in ((fields,set(prior)),(info,set(additions))):
            variants=source.get("variantFolders")
            if not isinstance(variants,dict):
                continue
            for vehicle,files in variants.items():
                if isinstance(files,list):
                    kept=[name for name in files if isinstance(name,str) and name in allowed]
                    if kept:
                        variant_map[vehicle]=list(dict.fromkeys([*variant_map.get(vehicle,[]),*kept]))
        target_data[post]={**info,**fields,"folders":list(dict.fromkeys([*prior,*additions])),"variantFolders":variant_map}
    save(manifest_file(destination_target),target_data)

def finish_install(a,root,target,names,mirror):
    enabled,expected=mirror
    outcome={"names":names}
    if enabled:
        opposite=other_target(target)
        report={"target":opposite,"copied":0,"skipped":0,"failed":0,"errors":[]}
        outcome["mirror"]=report
        try:
            if expected is None:
                raise ValueError(f"{INSTALL_TARGETS[opposite]} UserSkins was not available at the start of this install.")
            if copy_destination(root,target)!=expected:
                raise ValueError("The other game folder changed during this install. Retry or use Copy installed skins.")
            dest=copy_destination(root,target,create=True)
        except (ValueError,OSError) as exc:
            report["failed"]=len(names)
            report["errors"].append(str(exc))
        else:
            copied=[]
            for name in names:
                try:
                    if copy_skin_folder(root/name,dest):
                        report["copied"]+=1
                        copied.append(name)
                    else:
                        report["skipped"]+=1
                except (ValueError,OSError) as exc:
                    report["failed"]+=1
                    if len(report["errors"])<5:
                        report["errors"].append(str(exc))
            try:
                merge_copy_manifest(target,opposite,copied,dest)
            except OSError:
                report["errors"].append("Skins copied, but source links could not be saved.")
    return outcome if a.get("details") else names

def copy_selected(target,ids):
    # Do not accept paths or discover additional skins. The IDs are names from Installed.
    if (not isinstance(ids,list) or not ids or not all(isinstance(name,str)
            and name and not name.startswith(".") and not any(c in name for c in "/\\:\x00")
            and Path(name).name==name for name in ids)):
        raise ValueError("Select installed camouflage folders to copy.")
    with CHANGE:
        source=skins_root(target=target)
        destination=copy_destination(source,target)
        report={"copied":0,"skipped":0,"failed":0,"errors":[],"names":[],"skipped_loose":0}
        for name in dict.fromkeys(ids):
            try:
                matches=entry_paths(source,[name])
                if not matches:
                    raise ValueError("Skin was removed or cannot be copied. Rescan Installed.")
                path=matches[0]
                if not path.is_dir():
                    if path.is_file() and path.suffix.casefold()==".blk":
                        report["skipped"]+=1
                        report["skipped_loose"]+=1
                        continue
                    raise ValueError("Not a camouflage folder.")
                if not destination.is_dir():
                    destination=copy_destination(source,target,create=True)
                if copy_skin_folder(path,destination):
                    report["copied"]+=1
                    report["names"].append(path.name)
                else:
                    report["skipped"]+=1
            except (ValueError,OSError) as exc:
                report["failed"]+=1
                if len(report["errors"])<5:
                    report["errors"].append(f"{name}: {getattr(exc,'strerror',None) or exc}")
        try:
            merge_copy_manifest(target,other_target(target),report["names"],destination)
        except OSError:
            report["errors"].append("Skins copied, but source links could not be saved.")
        return report

def bulk_copy(target):
    with CHANGE:
        source=skins_root(target=target)
        destination=copy_destination(source,target)
        if not source.is_dir():
            return {"copied":0,"skipped":0,"failed":0,"errors":[]}
        destination=copy_destination(source,target,create=True)
        report=copy_skin_folders(source,destination)
        try:
            merge_copy_manifest(target,other_target(target),report.get("names",[]),destination)
        except OSError:
            report["errors"].append("Skins copied, but source links could not be saved.")
        return report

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

def match_map(session):
    try:
        response=session.get("http://127.0.0.1:8111/map_info.json",timeout=(0.2,0.3),allow_redirects=False)
        if 200 <= response.status_code < 300:
            data=response.json()
            if isinstance(data,dict) and isinstance(data.get("valid"),bool):
                return data["valid"]
    except (requests.RequestException,ValueError):
        pass
    return None

def hangar(check_match=False):
    """Use only the game's public local endpoints and never guess a model."""
    online=False
    flight_data=False
    with requests.Session() as s:
        s.trust_env=False
        in_match=match_map(s) if check_match else None
        endpoints=(("indicators","indicators"),("state","state"))
        if in_match is not True:
            endpoints+=(("","web"),)
        for path,source in endpoints:
            try:
                r=s.get("http://127.0.0.1:8111/"+path,timeout=(0.45,0.65),allow_redirects=False)
                online=True
                if not 200 <= r.status_code < 300:
                    continue
                if path:
                    data=r.json()
                    slug=indicator_vehicle(data)
                    if source=="state" and isinstance(data,dict):
                        flight_data=data.get("valid") is True
                else:
                    slug=hangar_slug(r.text)
                if slug:
                    return {"online":True,"slug":slug,"source":source,"status":"detected","inMatch":in_match}
            except (requests.RequestException,ValueError):
                continue
    status="no_vehicle_id" if flight_data else "waiting" if online else "offline"
    return {"online":online or in_match is not None,"slug":None,"source":None,"status":status,"inMatch":in_match}

def catalog_with_update(entries):
    vehicles={x.slug.lower():x for x in entries}
    for slug,(name,country,branch,role) in VEHICLES.items():
        vehicles.setdefault(slug,old.VehicleCatalogEntry(slug,name,country,branch,role))
    return vehicles

def get_catalog(force=False):
    with CATALOG:
        stale=None
        if force:
            fresh=catalog._fetch()
            if fresh is None:
                raise RuntimeError("WT Live vehicle catalog unavailable. Saved data was kept.")
            candidate=old.VehicleCatalog()
            candidate._build(fresh)
            if not candidate.all_vehicles():
                raise RuntimeError("WT Live returned an empty catalog. Saved data was kept.")
            catalog._vehicles=candidate._vehicles
            catalog.loaded=True
            save(catalog._cache_path().name,fresh)
        if not catalog.loaded:
            stale=read(catalog._cache_path(),{})
            catalog.load()
            if not catalog.loaded and isinstance(stale,dict) and stale:
                catalog._build(stale)
                catalog.loaded=bool(catalog.all_vehicles())
        official={x.slug.lower() for x in catalog.all_vehicles()}
        vehicles=catalog_with_update(catalog.all_vehicles())
        return [
            {**asdict(x),**({"game_update":UPDATE_NAME,"live_indexed":slug in official} if slug in VEHICLES else {})}
            for slug,x in vehicles.items()
        ]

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
        if not v.get("live_indexed",True):
            return {"posts":[],"hasMore":False,"awaitingLive":True}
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

PACK_DOWNLOAD_LIMIT=4 * 1024**3
PACK_ENTRY_LIMIT=20000
PACK_INDEX_LIMIT=32 * 1024**2
SKIN_TEXTURES={".dds",".tga",".png"}
SKIN_REFS=re.compile(r'(?im)\b(?:to|tex|texture)\s*:\s*t\s*=\s*"([^"\r\n]+)"')

def archive_entries(z,max_entries):
    info=z.infolist()
    if len(info)>max_entries:
        raise ValueError(f"Archive contains more than {max_entries:,} entries.")
    entries={}
    kinds=set()
    for x in info:
        raw_name=getattr(x,"orig_filename",x.filename)
        if len(raw_name)>2048:
            raise ValueError("Archive path is too long.")
        parts=tuple(safe_entry(raw_name))
        if len(parts)>64:
            raise ValueError("Archive folders are nested too deeply.")
        key=tuple(p.casefold() for p in parts)
        attrs=x.external_attr>>16
        if key in entries or stat.S_ISLNK(attrs) or x.external_attr & 0x400:
            raise ValueError("Duplicate path or linked entry in archive.")
        entries[key]=(parts,x)
        if not x.is_dir():
            kinds.add(Path(parts[-1]).suffix.lower())
    if ".blk" not in kinds or not kinds.intersection(SKIN_TEXTURES):
        raise ValueError("A skin needs a .blk and a DDS, TGA or PNG texture.")
    for key in entries:
        for i in range(1,len(key)):
            if key[:i] in entries and not entries[key[:i]][1].is_dir():
                raise ValueError("A ZIP file is also used as a folder.")
    return entries

def verify_archive_index(path):
    with path.open("rb") as f:
        end=zipfile._EndRecData(f)
    if end is None:
        raise ValueError("WT Live did not return a readable ZIP archive.")
    if end[zipfile._ECD_SIZE]>PACK_INDEX_LIMIT:
        raise ValueError("ZIP file list is too large to open safely.")

def check_zip(path):
    if path.stat().st_size>old.MAX_ZIP_SIZE:
        raise ValueError("Archive exceeds 2 GB.")
    verify_archive_index(path)
    with zipfile.ZipFile(path) as z:
        entries=archive_entries(z,old.MAX_ZIP_FILES)
        if sum(x.file_size for _,x in entries.values())>old.MAX_ZIP_SIZE:
            raise ValueError("Archive exceeds the 2 GB unpacked installation limit.")

def vehicle_key(text):
    return re.sub(r"[-_]+","_",text.casefold())

def select_vehicle_files(z,entries,vehicle):
    if not re.fullmatch(r"[a-z0-9][a-z0-9_.-]{0,139}",vehicle):
        return None
    blocks=[(key,parts,entry) for key,(parts,entry) in entries.items() if not entry.is_dir() and key[-1].endswith(".blk")]
    if len(blocks)<2:
        return None
    slug=vehicle_key(vehicle)
    matches=[(key,parts,entry) for key,parts,entry in blocks if (
        vehicle_key(Path(key[-1]).stem) in {slug,"template_"+slug} or
        (len(key)>1 and vehicle_key(key[-2]) in {slug,"template_"+slug} and key[-1] in {"content.blk","skin.blk","camouflage.blk"})
    )]
    if not matches:
        return None
    if len(matches)>24:
        raise ValueError("This pack contains more than 24 variants for the selected vehicle.")
    textures={}
    for key,(parts,entry) in entries.items():
        if not entry.is_dir() and Path(key[-1]).suffix in SKIN_TEXTURES:
            textures.setdefault(key[-1],[]).append(key)
    groups=[]
    for key,parts,block in matches:
        if block.file_size>512*1024:
            raise ValueError("The chosen vehicle has an unusually large BLK file.")
        with z.open(block) as source:
            text=source.read(512*1024+1).decode("utf-8-sig",errors="replace")
        refs=[ref for ref in SKIN_REFS.findall(text) if Path(ref.replace(chr(92),"/")).suffix.casefold() in SKIN_TEXTURES]
        if not refs:
            return None
        files={(parts[-1].casefold(),):((parts[-1],),block)}
        for ref in refs:
            if len(ref)>1024:
                raise ValueError("Texture reference is too long.")
            rel=tuple(safe_entry(ref.replace(chr(92)*2,chr(92))))
            if len(rel)>32:
                raise ValueError("Texture reference is nested too deeply.")
            norm=tuple(part.casefold() for part in rel)
            probes=(key[:-1]+norm,norm)
            src=next((k for k in probes if k in entries and not entries[k][1].is_dir()),None)
            if src is None:
                candidates=textures.get(norm[-1],[])
                if len(candidates)>1:
                    raise ValueError(f"The ZIP does not contain an unambiguous texture for {rel[-1]}.")
                if len(candidates)==1:
                    src=candidates[0]
            if src is None:
                continue
            if norm in files and files[norm][1] is not entries[src][1]:
                raise ValueError("Conflicting texture references in the selected variant.")
            files[norm]=(rel,entries[src][1])
        if len(files)>1:
            groups.append(list(files.values()))
    if not groups:
        raise ValueError("The chosen vehicle has no available texture files in the ZIP.")
    if sum(len(g) for g in groups)>old.MAX_ZIP_FILES or sum(e.file_size for g in groups for _,e in g)>old.MAX_ZIP_SIZE:
        raise ValueError("The selected vehicle still exceeds the 2 GB unpacked installation limit.")
    return groups

def extract_vehicle_files(z,stage,groups,cancelled):
    needed=sum(entry.file_size for group in groups for _,entry in group)
    if needed + 64*1024**2 > shutil.disk_usage(stage).free:
        raise ValueError("Not enough space to unpack the selected vehicle.")
    total=0
    names=[]
    for i,group in enumerate(groups,1):
        name=f"Variant {i}"
        root=stage/name
        root.mkdir()
        for parts,entry in group:
            path=root.joinpath(*parts)
            path.parent.mkdir(parents=True,exist_ok=True)
            written=0
            with z.open(entry) as source, path.open("xb") as target:
                while chunk:=source.read(256*1024):
                    if cancelled.is_set():
                        raise RuntimeError("Download cancelled.")
                    written+=len(chunk)
                    total+=len(chunk)
                    if written>entry.file_size or total>old.MAX_ZIP_SIZE:
                        raise ValueError("Selected archive data exceeds its verified size.")
                    target.write(chunk)
            if written!=entry.file_size:
                raise ValueError("The selected archive data is incomplete.")
        names.append(name)
    return old.DownloadResult(True,"Installed selected vehicle",names)

def install_download_archive(path,stage,title,vehicle,cancelled):
    if path.stat().st_size>PACK_DOWNLOAD_LIMIT:
        raise ValueError("Download archive exceeds 4 GB.")
    verify_archive_index(path)
    with zipfile.ZipFile(path) as z:
        entries=archive_entries(z,PACK_ENTRY_LIMIT)
        groups=select_vehicle_files(z,entries,vehicle)
        if groups:
            return extract_vehicle_files(z,stage,groups,cancelled),True
        oversized=(len(entries)>old.MAX_ZIP_FILES or path.stat().st_size>old.MAX_ZIP_SIZE or
                   sum(e.file_size for _,e in entries.values())>old.MAX_ZIP_SIZE)
        if oversized:
            if not vehicle:
                raise ValueError("This pack is too large to install in full. Pick your vehicle in Browse and download it again.")
            raise ValueError("This pack is too large to install in full, and it has no matching BLK for the selected vehicle.")
    return old.ZipSkinInstaller(stage).install_zip(path,skin_folder_name(title)),False

def is_link(p):
    return p.is_symlink() or getattr(p,"is_junction",lambda:False)()

def manifest_file(target):
    return f"manifest-{target}.json"

def manifest(target):
    _,_,prior=saved_games()
    legacy_target="dev" if is_dev_path(prior) else "live"
    fallback=read(STATE/"manifest.json",read(LEGACY/"installed_skins.json",{})) if target==legacy_target else {}
    return read(STATE/manifest_file(target),fallback)

def entry_paths(root,names):
    out=[]
    for n in names:
        if not isinstance(n,str) or not n or n in (".","..") or Path(n).name!=n or any(c in n for c in "/\\:"):
            continue
        p=root/n
        if not is_link(p) and p.exists() and p.resolve().parent==root.resolve():
            out.append(p)
    return out

def activate(stage,root,result,post="",info=None,target="live",folder_title=None):
    if not result.success:
        raise ValueError(result.message)
    entries=entry_paths(stage,result.installed_folders)
    if not entries:
        raise ValueError("No compatible skin was found.")
    old_manifest=manifest(target) if post else {}
    previous=old_manifest.get(post) or {}
    record=previous.get("folders",[]) if isinstance(previous,dict) else previous
    record=record if isinstance(record,list) else []
    existing_names={p.name for p in entry_paths(root,record) if p.is_dir()}
    variants=previous.get("variantFolders",{}) if isinstance(previous,dict) else {}
    variants={key:[name for name in names if isinstance(name,str) and name in existing_names]
              for key,names in variants.items() if isinstance(names,list)} if isinstance(variants,dict) else {}
    variant=(info or {}).get("universal_vehicle")
    selected_record=variants.get(variant,[]) if variant else ([] if variants else record)
    edited=previous.get("editedFolders",[]) if isinstance(previous,dict) else []
    if isinstance(edited,list):
        selected_record=[name for name in selected_record if name not in edited]
    prior=[p for p in entry_paths(root,selected_record) if p.is_dir()]
    moved=[]; created=[]
    rollback=Path(tempfile.mkdtemp(prefix="previous-",dir=stage)) if prior else None
    try:
        for p in prior:
            b=rollback/p.name
            p.rename(b); moved.append((p,b))
        for index,p in enumerate(entries,1):
            desired=p.name if folder_title is None else skin_folder_name(
                folder_title,p.name,index if len(entries)>1 else None)
            dest=old.unique_folder_path(root,desired)
            p.rename(dest); created.append((p,dest))
        if post:
            previous=previous if isinstance(previous,dict) else {}
            meta={k:v for k,v in (info or {}).items() if k!="universal_vehicle"}
            new_names=[dest.name for _,dest in created]
            if variant:
                variants[variant]=new_names
            preserved=[name for name in record if isinstance(name,str) and name in existing_names and name not in selected_record]
            old_manifest[post]={**previous, **meta, "folders":preserved+new_names, "variantFolders":variants}
            save(manifest_file(target),old_manifest)
    except Exception:
        for source,dest in reversed(created):
            dest.rename(source)
        for p,b in reversed(moved):
            b.rename(p)
        raise
    return [dest.name for _,dest in created]

def stage_cockpit_skin(stage,result,dest,post,info,folder_title):
    if not result.success:
        raise ValueError(result.message)
    entries=[p for p in entry_paths(stage,result.installed_folders) if p.is_dir()]
    if not entries:
        raise ValueError("No compatible skin was found.")
    temp=tempfile.TemporaryDirectory(prefix=".wtstudio-cockpit-",dir=dest.parent)
    try:
        root=Path(temp.name)
        names=[]
        for index,p in enumerate(entries,1):
            name=skin_folder_name(folder_title,p.name,index if len(entries)>1 else None)
            moved=old.unique_folder_path(root,name)
            p.rename(moved)
            names.append(moved.name)
        COCKPIT_STAGES[root.name]=(temp,dest,post,info)
        return {"stage":root.name,"names":[root.name+"/"+name for name in names]}
    except Exception:
        temp.cleanup()
        raise

def finish_cockpit_stage(a):
    with CHANGE:
        stage=COCKPIT_STAGES.pop(str(a.get("stage","")),None)
        if stage is None:
            return False
        temp,dest,post,info=stage
        try:
            name=a.get("saved")
            if not name or not post or skins_root(target="live")!=dest:
                return True
            matches=entry_paths(dest,[name])
            if not matches or not matches[0].is_dir() or not name.startswith("Cockpit + "):
                raise ValueError("The saved cockpit skin could not be found.")
            data=manifest("live")
            previous=data.get(post) or {}
            folders=previous.get("folders",[]) if isinstance(previous,dict) else previous
            folders=[p.name for p in entry_paths(dest,folders if isinstance(folders,list) else []) if p.is_dir()]
            if name not in folders:
                folders.append(name)
            edited=previous.get("editedFolders",[]) if isinstance(previous,dict) else []
            edited=[item for item in edited if item in folders] if isinstance(edited,list) else []
            if name not in edited:
                edited.append(name)
            data[post]={**(previous if isinstance(previous,dict) else {}),**info,"folders":folders,"editedFolders":edited}
            save(manifest_file("live"),data)
            return True
        finally:
            temp.cleanup()

def import_paths(a,req):
    target=install_target(a)
    paths=[Path(p) for p in a.get("paths",[])]
    if not paths or len(paths)>old.MAX_ZIP_FILES or any(is_link(p) for p in paths):
        raise ValueError("Pick a skin ZIP, extracted folder or .blk and textures.")
    if a.get("folders_only") and any(not p.is_dir() for p in paths):
        raise ValueError("Unpack the ZIP first, then import the folder.")
    with CHANGE:
        expected=skins_root(target=target)
        mirror=mirror_snapshot(expected,target)
    for p in paths:
        if p.is_file() and p.suffix.lower()==".zip":
            check_zip(p)
        elif p.is_dir():
            for count,child in enumerate(p.rglob("*"),1):
                if count>old.MAX_ZIP_FILES or is_link(child):
                    raise ValueError("Too many entries or a linked item in the imported folder.")
    with CHANGE:
        dest=skins_root(True,target=target)
        if dest!=expected:
            raise ValueError("The selected game folder changed during this import. Start it again.")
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
            names=activate(stage,dest,old.DownloadResult(True,"Installed",folders))
            return finish_install(a,dest,target,names,mirror)

def receive_download(url,path,req,target,cancelled):
    retryable_status={408,425,429,500,502,503,504}
    with requests.Session() as session:
        for attempt in range(3):
            try:
                current=url
                for _ in range(8):
                    if cancelled.is_set():
                        raise RuntimeError("Download cancelled.")
                    if not trusted(current) or scalar_text(current)!=current:
                        raise ValueError("Unexpected or invalid download URL.")
                    with session.get(current,headers={"User-Agent":"Mozilla/5.0","Accept-Encoding":"identity"},stream=True,timeout=(8,25),allow_redirects=False) as r:
                        if r.is_redirect:
                            location=r.headers.get("Location")
                            if not location:
                                raise ValueError("WT Live redirected without a download link.")
                            current=urljoin(current,location)
                            continue
                        r.raise_for_status()
                        if "text/html" in r.headers.get("content-type","").lower():
                            raise ValueError("WT Live returned a page instead of the ZIP.")
                        length=r.headers.get("content-length","")
                        wire_total=int(length) if length.isascii() and 0<len(length)<=20 and length.isdigit() else 0
                        total=wire_total if r.headers.get("content-encoding","identity").strip().lower() in ("","identity") else 0
                        if wire_total>PACK_DOWNLOAD_LIMIT:
                            raise ValueError("Download archive exceeds 4 GB.")
                        if total and total+64*1024**2>shutil.disk_usage(path.parent).free:
                            raise ValueError("Not enough free space to download this archive.")
                        n=0
                        last=0
                        with path.open("wb") as file:
                            for chunk in r.iter_content(65536):
                                if cancelled.is_set():
                                    raise RuntimeError("Download cancelled.")
                                if not chunk:
                                    continue
                                n+=len(chunk)
                                if n>PACK_DOWNLOAD_LIMIT:
                                    raise ValueError("Download archive exceeds 4 GB.")
                                file.write(chunk)
                                if time.monotonic()-last>.12:
                                    send({"id":req,"event":{"stage":"Downloading","received":n,"total":total,"target":target}})
                                    last=time.monotonic()
                        if not n or (total and n!=total):
                            raise requests.exceptions.ChunkedEncodingError("Incomplete download")
                        return
                raise RuntimeError("WT Live sent too many download redirects.")
            except requests.exceptions.SSLError as exc:
                raise ValueError("The secure connection to WT Live could not be verified.") from exc
            except requests.HTTPError as exc:
                status=exc.response.status_code if exc.response is not None else None
                if status in (401,403,404,410):
                    raise ValueError(f"WT Live refused this file or it is no longer available (HTTP {status}). Open the post to check its download.") from exc
                if status not in retryable_status:
                    raise ValueError(f"WT Live could not serve the file (HTTP {status})." if status else "WT Live could not serve the file.") from exc
                message=f"WT Live is busy or unavailable (HTTP {status}). Try downloading again in a moment."
            except (requests.Timeout,requests.ConnectionError,requests.exceptions.ChunkedEncodingError,requests.exceptions.ContentDecodingError):
                message="The download stopped before the whole file arrived. Check your connection and try again."
            except requests.RequestException as exc:
                raise ValueError("WT Live could not complete this download. Open the post to check its download.") from exc
            if attempt==2:
                raise ValueError(message)
            if cancelled.wait(.2*(attempt+1)):
                raise RuntimeError("Download cancelled.")

def download(a,req):
    url=str(a.get("url",""))
    if not trusted(url):
        raise ValueError("This download is not on an official WT Live host.")
    target=install_target(a)
    staged=a.get("cockpit_stage") is True
    if staged and target!="live":
        raise ValueError("Cockpit editing requires the Live game.")
    with CHANGE:
        dest=skins_root(True,target=target)
        mirror=None if staged else mirror_snapshot(dest,target)
    with CANCEL_LOCK:
        cancelled=CANCEL.setdefault(req,threading.Event())
    try:
        with tempfile.TemporaryDirectory(prefix="wtstudio-download-") as tmp:
            path=Path(tmp)/"skin.zip"
            receive_download(url,path,req,target,cancelled)
            if cancelled.is_set():
                raise RuntimeError("Download cancelled.")
            send({"id":req,"event":{"stage":"Preparing cockpit" if staged else "Installing","received":0,"total":0,"target":target}})
            vehicle=str(a.get("vehicle","")).lower()
            with CHANGE:
                if skins_root(True,target=target)!=dest:
                    raise ValueError("The selected game folder changed during this download. Start it again.")
                with tempfile.TemporaryDirectory(prefix=".wtstudio-stage-",dir=dest.parent) as tmp2:
                    stage=Path(tmp2)
                    supplied_title=scalar_text(str(a.get("title") or "")).strip()[:250]
                    archive_name=PurePosixPath(str(a.get("fileName") or "").replace(chr(92),"/")).stem
                    folder_title=supplied_title or archive_name or "Skin"
                    try:
                        res,selected=install_download_archive(path,stage,folder_title,vehicle,cancelled)
                    except (zipfile.BadZipFile,UnicodeDecodeError) as exc:
                        raise ValueError("WT Live returned a damaged ZIP or one with unreadable file names.") from exc
                    except NotImplementedError as exc:
                        raise ValueError("The ZIP uses a compression format the app does not support.") from exc
                    post=str(a.get("post",""))
                    if not re.fullmatch(r"https://live\.warthunder\.com/post/\d+/[A-Za-z-]+/",post): post=""
                    info={}
                    title=supplied_title[:200]
                    thumbnail=scalar_text(str(a.get("thumbnail","")))
                    if selected:
                        info["universal_vehicle"]=vehicle
                        folder_title=f"{folder_title} - {vehicle}"
                    if title: info["title"]=title
                    if trusted(thumbnail): info["thumbnail"]=thumbnail
                    if not selected and re.fullmatch(r"[a-z0-9][a-z0-9_.-]{0,139}",vehicle):info["vehicle"]=vehicle
                    if staged:
                        if cancelled.is_set(): raise RuntimeError("Download cancelled.")
                        return stage_cockpit_skin(stage,res,dest,post,{k:v for k,v in info.items() if k!="universal_vehicle"},folder_title)
                    if cancelled.is_set():
                        raise RuntimeError("Download cancelled.")
                    names=activate(stage,dest,res,post,info,target,folder_title)
                    return finish_install(a,dest,target,names,mirror)
    except OSError as exc:
        if exc.errno==errno.ENOSPC or getattr(exc,"winerror",None) in (39,112):
            raise ValueError("There is not enough free disk space to finish this skin.") from exc
        if isinstance(exc,PermissionError):
            raise ValueError("Windows denied access while installing this skin. Make sure the game folder is writable and the files are not in use.") from exc
        raise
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
    return catalog_with_update(entries)

_SKIN_CHANGE_SUFFIXES={".blk",".dds",".tga",".png",".jpg",".jpeg",".bmp",".ktx",".ktx2",".webp"}


def installed_entry_stat(path):
    try:
        info=path.lstat()
    except OSError:
        return None
    if stat.S_ISLNK(info.st_mode) or getattr(info,"st_file_attributes",0) & getattr(stat,"FILE_ATTRIBUTE_REPARSE_POINT",0x400):
        return None
    return info


def installed_file_times(info):
    birth=getattr(info,"st_birthtime_ns",None)
    if birth is None and os.name=="nt":
        birth=info.st_ctime_ns
    return max(info.st_mtime_ns,birth or 0)


def installed_skin_info(path):
    info=installed_entry_stat(path)
    if info is None:
        return None
    if stat.S_ISREG(info.st_mode):
        if path.suffix.casefold()==".blk":
            return "loose configuration",info.st_size,installed_file_times(info),[path]
        return None
    if not stat.S_ISDIR(info.st_mode):
        return None
    birth=getattr(info,"st_birthtime_ns",None)
    newest=birth if birth is not None else (info.st_ctime_ns if os.name=="nt" else 0)
    size=0
    configs=[]
    pending=[path]
    while pending:
        folder=pending.pop()
        current=installed_entry_stat(folder)
        if current is None or not stat.S_ISDIR(current.st_mode):
            continue
        try:
            children=list(folder.iterdir())
        except OSError:
            continue
        for child in children:
            entry=installed_entry_stat(child)
            if entry is None:
                continue
            if stat.S_ISDIR(entry.st_mode):
                pending.append(child)
            elif stat.S_ISREG(entry.st_mode):
                size+=entry.st_size
                ext=child.suffix.casefold()
                if ext in _SKIN_CHANGE_SUFFIXES:
                    newest=max(newest,installed_file_times(entry))
                if ext==".blk":
                    configs.append(child)
    return ("folder",size,newest,sorted(configs,key=lambda p:(str(p).casefold(),str(p))))


def installed_vehicle(path, vehicles, configs, cockpit_aircraft=None):
    def identify(asset):
        name=asset.casefold().strip().split("/")[-1].rstrip("*")
        name=Path(name).stem
        while name:
            if name in vehicles:
                return vehicles[name]
            name=name.rpartition("_")[0]
        return None

    matches={}
    for index, config in enumerate(configs):
        if index>=24: break
        if installed_entry_stat(config) is None or (path.is_dir() and not config.resolve().is_relative_to(path.resolve())):continue
        assets=[]
        try:
            with config.open("rb") as f:
                contents=f.read(96*1024).decode("utf-8-sig",errors="replace")
            assets=re.findall(r'from\s*:\s*t\s*=\s*"([^"]+)"',contents)
        except OSError:
            pass
        if cockpit_aircraft is not None and any(re.search(r"_cockpit(?:_|\*|$)|_interior_",asset.lower()) for asset in assets):
            candidate=vehicle_slug(config.stem)
            if candidate and candidate not in cockpit_aircraft:
                cockpit_aircraft.append(candidate)
        for asset in [config.name,*assets]:
            match=identify(asset)
            if match:matches[match.slug]=match
    if not matches and path.is_dir():
        match=vehicles.get(path.name.casefold())
        if match:matches[match.slug]=match
    return list(matches.values())

def installed(target):
    try: dest=skins_root(target=target)
    except ValueError: return {"items":[],"manifest":{}}
    if not dest.is_dir(): return {"items":[],"manifest":{}}
    index={}; by_name={}
    for post,record in manifest(target).items():
        info=record if isinstance(record,dict) else {}
        names=info.get("folders",[]) if info else record
        if isinstance(names,list):
            kept=[p.name for p in entry_paths(dest,names)]
            if kept:index[post]=kept
            for name in kept:by_name[name]=(post,info)
    vehicles=installed_catalog()
    items=[]
    for p in dest.iterdir():
        if p.name.startswith("."):
            continue
        summary=installed_skin_info(p)
        if summary is None:
            continue
        kind,size,changed,configs=summary
        item={"id":p.name,"title":p.name if kind=="folder" else p.stem,"kind":kind,"size":size,"changedAt":changed//1_000_000}
        post,info=by_name.get(p.name,("",{}))
        cockpit_aircraft=[]
        matches=installed_vehicle(p,vehicles,configs,cockpit_aircraft if kind=='folder' else None)
        if cockpit_aircraft:item['cockpitAircraft']=cockpit_aircraft
        variants=info.get("variantFolders",{})
        preferred_slug=next((v for v,names in variants.items() if isinstance(names,list) and p.name in names),
                            info.get("vehicle","")) if isinstance(variants,dict) else info.get("vehicle","")
        preferred=vehicles.get(preferred_slug)
        if preferred:
            matches=[preferred,*(v for v in matches if v.slug!=preferred.slug)]
        item["vehicles"]=[asdict(v) for v in matches]
        if post:item["post"]=post
        if info.get("title"):item["title"]=info["title"]
        if trusted(info.get("thumbnail")):item["thumbnail"]=info["thumbnail"]
        items.append((changed,item))
    items.sort(key=lambda entry:(-entry[0],entry[1]["title"].casefold(),entry[1]["id"].casefold(),entry[1]["id"]))
    return {"items":[item for _,item in items],"manifest":index}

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
    if post not in manifest(install_target(a)):return ""
    try:
        response=requests.get(post,timeout=(4,6),allow_redirects=False)
        if response.status_code!=200:return ""
        parser=PostPreview()
        parser.feed(response.text)
        if trusted(parser.thumbnail):return parser.thumbnail
    except requests.RequestException:
        pass
    return ""

def delete_skins(ids,target):
    with CHANGE:
        dest=skins_root(target=target)
        choices=entry_paths(dest,ids)
        actual={p.name for p in dest.iterdir()} if dest.is_dir() else set()
        if len(choices)!=len(ids) or any(p.name not in actual or p.name.startswith(".") for p in choices):
            raise ValueError("An installed skin was not found. Scan again before removing it.")
        for p in choices:
            info=installed_entry_stat(p)
            if info is None or not (stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode) and p.suffix.casefold()==".blk"):
                raise ValueError("The selection includes an item that is not an installed skin.")
        removed=set()
        failure=None
        for p in choices:
            try:
                if p.is_dir():
                    shutil.rmtree(p)
                else:
                    p.unlink()
                removed.add(p.name)
            except OSError as exc:
                failure=ValueError(f'Could not remove "{p.name}". Close any program using its files and try again. ({exc.strerror or exc})')
                break
        data=manifest(target)
        changed=False
        for post,entry in list(data.items()):
            old_names=entry.get("folders",[]) if isinstance(entry,dict) else entry
            if not isinstance(old_names,list):
                continue
            names=[name for name in old_names if not isinstance(name,str) or name not in removed]
            if names==old_names:
                continue
            changed=True
            if not names:
                data.pop(post,None)
            elif isinstance(entry,dict):
                variants=entry.get("variantFolders")
                entry["folders"]=names
                if isinstance(variants,dict):
                    entry["variantFolders"]={
                        v:[name for name in files if isinstance(name,str) and name not in removed]
                        for v,files in variants.items() if isinstance(files,list)
                    }
            else:
                data[post]=names
        if changed:
            try: save(manifest_file(target),data)
            except OSError: pass
        if failure is not None:
            raise failure
        return len(removed)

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
    if cmd=="install_studio_update":
        install_update(a["tag"],a["current"],STATE/"updates")
        return True
    if cmd=="ping":return {"runtime":"Original Python backend"}
    if cmd=="catalog":return get_catalog(bool(a.get("force")))
    if cmd=="hangar":return hangar(a.get("checkMatch") is True)
    if cmd=="feed":return feed(a)
    if cmd=="settings":
        with CHANGE:
            target=install_target()
            return {**all_game_settings(target),"favorites":read(STATE/"favorites.json",read(LEGACY/"favorites.json",[]))}
    if cmd=="set_mirror":
        with CHANGE:
            if not isinstance(a.get("enabled"),bool):
                raise ValueError("Invalid mirror setting.")
            remember_settings({"mirror_installs":a["enabled"]})
            return all_game_settings(install_target())
    if cmd=="copy_skins":
        if a.get("source") not in INSTALL_TARGETS:
            raise ValueError("Choose Live or Dev as the source.")
        return bulk_copy(a["source"])
    if cmd=="copy_selected_skins":
        if a.get("source") not in INSTALL_TARGETS:
            raise ValueError("Choose Live or Dev as the source.")
        return copy_selected(a["source"],a.get("ids"))
    if cmd in ("set_target","set_game"):
        with CHANGE:
            selected,paths,prior=saved_games()
            target=install_target(a)
            if cmd=="set_game":
                raw=str(a.get("path",""))
                path=validate_game(raw) if raw else detect_game(target)
                if not path:
                    raise ValueError(f"War Thunder {INSTALL_TARGETS[target]} was not found. Choose its installation folder.")
                if target=="live" and is_dev_path(path):
                    raise ValueError("This is a Dev installation. Select Dev Server before choosing this folder.")
                if target=="dev" and steam_live_folder(path):
                    raise ValueError("This is the Steam Live installation. Select Live game before choosing this folder.")
                other="dev" if target=="live" else "live"
                if game_root(other)==path:
                    raise ValueError("Live and Dev must use different game folders.")
                paths={**paths,target:str(path)}
            else:
                selected=target
            remember_settings({"wt_dir":prior,"game_paths":paths,"install_target":selected})
            return all_game_settings(selected)
    if cmd=="favorites":
        data=a.get("urls",[])
        save("favorites.json",[u for u in data[:3000] if isinstance(u,str) and u.startswith("https://live.warthunder.com/post/")])
        return True
    if cmd=="installed":return installed(install_target(a))
    if cmd=="installed_preview":return installed_preview(a)
    if cmd=="vehicle_symbols":return vehicle_symbols()
    if cmd=="delete_skins":
        ids=a.get("ids")
        if not isinstance(ids,list) or not ids or not all(isinstance(item,str) for item in ids):
            raise ValueError("Select at least one skin to remove.")
        return delete_skins(list(dict.fromkeys(ids)),install_target(a))
    if cmd=="import":return import_paths(a,req)
    if cmd=="download":return download(a,req)
    if cmd=="finish_cockpit_stage":return finish_cockpit_stage(a)
    if cmd=="cancel":
        with CANCEL_LOCK:
            event=CANCEL.get(a.get("id"))
            if event:event.set()
        return bool(event)
    if cmd=="folder":
        return str(skins_root(bool(a.get("create")),target=install_target(a)))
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
