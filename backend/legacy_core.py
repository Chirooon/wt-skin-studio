# Extracted compatibility backend; kept here so this source distribution can build independently.
from __future__ import annotations
import os, re, html, json, time, threading, zipfile, shutil, tempfile, traceback
from pathlib import Path
from datetime import datetime
from dataclasses import dataclass, field
from typing import Optional, List, Dict, Tuple, Any
import requests
WT_LIVE_BASE = 'https://live.warthunder.com'
WT_LIVE_API = f'{WT_LIVE_BASE}/api/feed/get_regular/'
WT_LIVE_HEAD_API = f'{WT_LIVE_BASE}/api/feed/get_head/'
DEFAULT_TIMEOUT = 15
RETRY_ATTEMPTS = 2
RETRY_DELAY = 1.0
FEED_PAGE_SIZE = 25
CATALOG_CACHE_TTL = 24 * 3600
MAX_ZIP_FILES = 5000
MAX_ZIP_SIZE = 2 * 1024 * 1024 * 1024
COMMON_WT_PATHS = ['C:\\Program Files\\War Thunder', 'C:\\Program Files (x86)\\War Thunder', 'C:\\Games\\War Thunder', 'D:\\Games\\War Thunder', 'E:\\Games\\War Thunder', os.path.expandvars('%LOCALAPPDATA%\\War Thunder'), os.path.expandvars('%APPDATA%\\War Thunder')]

@dataclass
class VehicleInfo:
    raw_id: str = ''
    display_name: str = ''
    country: str = ''
    vehicle_type: str = ''
    vehicle_class: str = ''
    is_detected: bool = False
    is_known: bool = False
    source: str = 'None'

@dataclass
class VehicleCatalogEntry:
    """One vehicle from WT Live's own filter catalog (get_head fragment)."""
    slug: str
    name: str
    country: str = ''
    vehicle_type: str = ''
    vehicle_class: str = ''
    skin_count: int = 0

@dataclass
class SkinPost:
    post_id: str
    lang_group: int
    title: str
    creator: str
    thumbnail_url: str
    download_count: int
    publication_date: str
    vehicle_name: str
    vehicle_country: str
    post_url: str
    download_url: str
    file_name: str
    likes: int = 0
    file_size: int = 0
    description: str = ''
    pbr_ready: bool = False
    raw_data: Dict[str, Any] = field(default_factory=dict)

@dataclass
class DownloadResult:
    success: bool
    message: str
    installed_folders: List[str] = field(default_factory=list)
    error_detail: str = ''

def safe_filename(name: str) -> str:
    name = re.sub('[<>:"/\\\\|?*]', '_', name)
    name = name.strip('. ')
    return name or 'UnnamedSkin'

def loose_name(name: str) -> str:
    """
    Aggressive normalization for installed-name matching: lowercase
    with spaces, underscores and hyphens collapsed away, so
    'My Skin_v2', 'my-skin-v2' and 'my skin v2' all compare equal.
    Used to recognize skins downloaded manually with slightly
    different folder/file names.
    """
    return re.sub('[\\s_\\-]+', '', (name or '').lower())

def dir_total_size(path: Path) -> int:
    """Total byte size of every file under path (recursive). Used for
    the installed-skin footprint index (no-duplicate rule)."""
    total = 0
    try:
        for f in path.rglob('*'):
            if f.is_file():
                try:
                    total += f.stat().st_size
                except OSError:
                    pass
    except OSError:
        pass
    return total

def format_bytes(n: int) -> str:
    """Human-readable byte size (Installed cards / skin metadata)."""
    if n <= 0:
        return '0 B'
    for unit in ('B', 'KB', 'MB', 'GB'):
        if n < 1024 or unit == 'GB':
            return f'{n:.1f} {unit}' if unit != 'B' else f'{n} {unit}'
        n /= 1024
    return f'{n:.1f} GB'

def prettify_slug(slug: str) -> str:
    """
    Best-effort display name for vehicle slugs that are not in the WT
    Live catalog: 'f_16c_early' -> 'F 16C Early'. Known vehicles use
    the catalog's proper display name instead (e.g. 'F-16A').
    """
    if not slug:
        return ''
    text = re.sub('[\\s_\\-]+', ' ', slug).strip()
    text = re.sub('\\s+', ' ', text)
    return text.title() if text else slug

def unique_folder_path(base_dir: Path, desired_name: str) -> Path:
    candidate = base_dir / desired_name
    if not candidate.exists():
        return candidate
    counter = 2
    while True:
        candidate = base_dir / f'{desired_name} ({counter})'
        if not candidate.exists():
            return candidate
        counter += 1

def parse_date_safe(date_str: str) -> datetime:
    if not date_str:
        return datetime.min
    formats = ['%Y-%m-%dT%H:%M:%S', '%Y-%m-%d %H:%M:%S', '%d.%m.%Y', '%d/%m/%Y', '%Y-%m-%d', '%a, %d %b %Y %H:%M:%S']
    for fmt in formats:
        try:
            return datetime.strptime(date_str.strip(), fmt)
        except ValueError:
            continue
    return datetime.min

def settings_dir() -> Path:
    appdata = os.environ.get('APPDATA') or os.path.expanduser('~')
    return Path(appdata) / 'WTSkinManager'

def strip_html(text: str) -> str:
    """Plain-text version of an HTML description (for tooltips/titles)."""
    text = re.sub('<br\\s*/?>', ' ', text, flags=re.I)
    text = re.sub('<[^>]+>', ' ', text)
    text = html.unescape(text)
    return re.sub('\\s+', ' ', text).strip()

def parse_hangar_type(html_text: str) -> Optional[str]:
    """
    Extract the vehicle slug currently selected in the hangar from War
    Thunder's local web interface HTML (http://localhost:8111/).

    The page embeds the equipped vehicle in an element like:
        <li id="ind-type" style="">type=f_16a_block_10</li>
    Returns the slug ('f_16a_block_10') or None when the element is
    missing (e.g. not in a hangar / page layout changed).
    """
    if not html_text:
        return None
    m = re.search('id=["\\\']?ind-type\\b["\\\']?[^>]*>\\s*type=([A-Za-z0-9_.\\-]+)', html_text)
    return m.group(1) if m else None

def parse_indicators_type(data) -> Optional[str]:
    """
    Extract the equipped vehicle slug from the game's /indicators JSON
    (http://127.0.0.1:8111/indicators) — the local telemetry service
    the game itself exposes, more reliable than the HTML page.

    The vehicle normally sits in the top-level 'type' field:
        {"valid": true, "type": "fa_18c_late", "alt": 0, ...}
    Some client builds nest it, so fall back to a recursive search for
    any string-valued 'type' key. Returns None when no vehicle is
    reported (e.g. loading screen) or the payload is not a mapping.
    """
    if not isinstance(data, dict):
        return None
    vehicle = data.get('type')
    if isinstance(vehicle, str) and vehicle.strip():
        return vehicle.strip()

    def recursive_find(obj):
        if isinstance(obj, dict):
            for key, value in obj.items():
                if key.lower() == 'type' and isinstance(value, str) and value.strip():
                    return value.strip()
                result = recursive_find(value)
                if result:
                    return result
        elif isinstance(obj, list):
            for item in obj:
                result = recursive_find(item)
                if result:
                    return result
        return None
    return recursive_find(data)

def extract_vehicle_filter(vehicle: VehicleInfo) -> Dict[str, str]:
    """
    Build the WT Live feed filter params for the current vehicle.

    Verified against live.warthunder.com:
      - 'vehicle' alone filters the feed correctly; country/type/class are
        sent as well so the request matches the site's own feed URLs
        (e.g. /feed/camouflages/?vehicleCountry=usa&vehicleType=aircraft
        &vehicleClass=assault&vehicle=a_10a_late).
      - A slug the site does not know yields ZERO results (the filter echo
        becomes vehicle=any and the list is empty), so an unknown vehicle
        id must never be sent.
    """
    filt = {}
    if vehicle.raw_id and vehicle.is_known:
        filt['vehicle'] = vehicle.raw_id
    if vehicle.raw_id and vehicle.is_known and vehicle.country:
        filt['vehicleCountry'] = vehicle.country
    if vehicle.raw_id and vehicle.is_known and vehicle.vehicle_type:
        filt['vehicleType'] = vehicle.vehicle_type
    if vehicle.raw_id and vehicle.is_known and vehicle.vehicle_class:
        filt['vehicleClass'] = vehicle.vehicle_class
    return filt

class WarThunderPathDetector:

    @staticmethod
    def find_steam_libraries() -> List[Path]:
        libs = []
        try:
            import winreg
            for reg_path in ['SOFTWARE\\Valve\\Steam', 'SOFTWARE\\WOW6432Node\\Valve\\Steam']:
                try:
                    key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, reg_path)
                    steam_path, _ = winreg.QueryValueEx(key, 'SteamPath')
                    winreg.CloseKey(key)
                    steam_path = Path(steam_path)
                    libs.append(steam_path)
                    vdf = steam_path / 'steamapps' / 'libraryfolders.vdf'
                    if vdf.exists():
                        text = vdf.read_text(encoding='utf-8', errors='ignore')
                        for m in re.finditer('"path"\\s+"([^"]+)"', text):
                            libs.append(Path(m.group(1)))
                except OSError:
                    continue
        except ImportError:
            pass
        return list(dict.fromkeys(libs))

    @staticmethod
    def detect() -> Optional[Path]:
        for lib in WarThunderPathDetector.find_steam_libraries():
            wt = lib / 'steamapps' / 'common' / 'War Thunder'
            if wt.is_dir():
                return wt
        for p in COMMON_WT_PATHS:
            path = Path(p)
            if path.is_dir():
                return path
        return None

    @staticmethod
    def ensure_userskins(wt_dir: Optional[Path], log_callback=None) -> Optional[Path]:
        if wt_dir is None:
            return None
        userskins = wt_dir / 'UserSkins'
        if not userskins.exists():
            try:
                userskins.mkdir(parents=True, exist_ok=True)
                if log_callback:
                    log_callback(f'Created UserSkins directory: {userskins}')
            except OSError as e:
                if log_callback:
                    log_callback(f'Failed to create UserSkins: {e}')
                return None
        return userskins

class VehicleCatalog:
    """
    Resolves a raw vehicle id (e.g. 'a_10a_late') into the exact filter
    values live.warthunder.com itself uses for its feed URLs:
      country=usa, type=aircraft, class=assault, display name='A-10A Late'.

    Source: POST /api/feed/get_head/ (content=camouflage). The response
    embeds the site's filter sidebar as an inline 'const filters = {...}'
    JSON: every vehicle variant carries 'value', 'name', 'count' and a
    'dep' object with the matching vehicleCountry / vehicleType /
    vehicleClass values. This is the same taxonomy the website filters
    with, so resolved filters always match the site's own URLs.

    The catalog (~3300 vehicles, ~500 KB) is cached on disk for a day.
    """
    _FILTERS_RE = re.compile('const filters = (\\{.*?\\});', re.S)

    def __init__(self, log_callback=None):
        self._log = log_callback or (lambda msg: None)
        self._vehicles: Dict[str, VehicleCatalogEntry] = {}
        self.loaded = False

    def load(self):
        """Load from cache, otherwise fetch from WT Live (blocking)."""
        data = self._load_cache()
        if data is None:
            data = self._fetch()
            if data is not None:
                self._save_cache(data)
        if data:
            self._build(data)
        self.loaded = bool(self._vehicles)
        if self.loaded:
            self._log(f'Vehicle catalog loaded: {len(self._vehicles)} vehicles.')
        else:
            self._log('Vehicle catalog unavailable — country/type/class cannot be resolved. Manual vehicle picking will be limited to raw ids.')

    def _cache_path(self) -> Path:
        return settings_dir() / 'wt_vehicle_catalog.json'

    def _load_cache(self) -> Optional[Dict]:
        path = self._cache_path()
        try:
            if not path.exists():
                return None
            age = time.time() - path.stat().st_mtime
            if age > CATALOG_CACHE_TTL:
                return None
            data = json.loads(path.read_text(encoding='utf-8'))
            return data if isinstance(data, dict) and data else None
        except (OSError, json.JSONDecodeError):
            return None

    def _save_cache(self, data: Dict):
        path = self._cache_path()
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
        except OSError as e:
            self._log(f'Could not cache vehicle catalog: {e}')

    def _fetch(self) -> Optional[Dict]:
        """
        Fetch the get_head fragment and extract the biggest 'const filters'
        JSON blob from it. Returns the parsed dict or None.
        """
        headers = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'X-Requested-With': 'XMLHttpRequest', 'Referer': f'{WT_LIVE_BASE}/feed/camouflages/'}
        try:
            r = requests.post(WT_LIVE_HEAD_API, data={'content': 'camouflage'}, headers=headers, timeout=DEFAULT_TIMEOUT)
            r.raise_for_status()
        except requests.RequestException as e:
            self._log(f'Vehicle catalog fetch failed: {e}')
            return None
        best = None
        best_count = 0
        for m in self._FILTERS_RE.finditer(r.text):
            try:
                data = json.loads(m.group(1))
            except json.JSONDecodeError:
                continue
            veh = data.get('vehicle') if isinstance(data, dict) else None
            count = len(veh.get('variants', [])) if isinstance(veh, dict) else 0
            if count > best_count:
                best, best_count = (data, count)
        if best is None:
            self._log("Vehicle catalog: no 'const filters' JSON found.")
        return best

    def _build(self, data: Dict):
        veh = data.get('vehicle') or {}
        variants = veh.get('variants') or []
        for v in variants:
            if not isinstance(v, dict) or v.get('separator'):
                continue
            slug = v.get('value')
            if not slug or slug == 'any':
                continue
            dep = v.get('dep') or {}
            country = dep.get('vehicleCountry') or []
            vtype = dep.get('vehicleType') or []
            vclass = dep.get('vehicleClass') or []
            self._vehicles[slug] = VehicleCatalogEntry(slug=slug, name=str(v.get('name') or slug), country=str(country[0]) if country else '', vehicle_type=str(vtype[0]) if vtype else '', vehicle_class=str(vclass[0]) if vclass else '', skin_count=int(v.get('count') or 0))

    def resolve(self, raw_id: str) -> Optional[VehicleCatalogEntry]:
        """Exact catalog lookup for a vehicle id like 'a_10a_late'."""
        if not raw_id or not self.loaded:
            return None
        return self._vehicles.get(raw_id.strip().lower())

    def resolve_fuzzy(self, raw_id: str) -> Optional[VehicleCatalogEntry]:
        """
        Exact lookup first; fall back to a unique suffix match. Hangar
        slugs (localhost:8111 'type=...') occasionally carry a country
        prefix that the WT Live filter catalog omits (or vice versa), so
        'f_16a_block_10' also matches 'usa_f_16a_block_10'.
        """
        entry = self.resolve(raw_id)
        if entry or not raw_id or (not self.loaded):
            return entry
        rid = raw_id.strip().lower()
        candidates = [slug for slug in self._vehicles if slug.endswith(rid)]
        if candidates:
            best = max(candidates, key=len)
            return self._vehicles[best]
        return None

    def all_vehicles(self) -> List[VehicleCatalogEntry]:
        return sorted(self._vehicles.values(), key=lambda e: (e.skin_count == 0, e.name.lower()))

class WTLiveClient:
    """
    WT Live feed client. Contract verified directly against
    live.warthunder.com (see module docstring for details):
      - POST /api/feed/get_regular/ with content/sort/page + vehicle* filters.
      - 'page' is 0-based; 'sort' accepts created/downloads/rating/comments.
      - Feed items contain file.link (zip), images[].src (thumbnails),
        author.nickname, created (unix seconds), downloads, likes.
      - Posts open at /post/{lang_group}/{language}/.
      - Download links are public; no auth or cookies required.
    """

    def __init__(self, log_callback=None):
        self._log = log_callback or (lambda msg: None)
        self._session = requests.Session()
        self._session.headers.update({'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36', 'Accept': 'application/json, text/plain, */*', 'Accept-Language': 'en-US,en;q=0.9', 'Referer': 'https://live.warthunder.com/feed/camouflages/', 'X-Requested-With': 'XMLHttpRequest', 'Origin': 'https://live.warthunder.com'})

    def fetch_posts(self, page: int=0, vehicle: Optional[VehicleInfo]=None, search_query: str='', sort: str='created') -> List[SkinPost]:
        payload = {'content': 'camouflage', 'sort': sort, 'page': str(page)}
        if vehicle:
            payload.update(extract_vehicle_filter(vehicle))
        if search_query.strip():
            payload['searchString'] = search_query.strip()
        self._log(f'WT Live request: {payload}')
        try:
            resp = self._request_with_retry(WT_LIVE_API, payload)
            self._log(f'WT Live response: status={resp.status_code}, bytes={len(resp.content)}')
            data = resp.json()
        except Exception as e:
            self._log(f'WT Live request failed: {e}')
            return []
        posts = self._parse_posts(data)
        self._log(f'Parsed {len(posts)} posts.')
        return posts

    def _request_with_retry(self, url: str, payload: Dict) -> requests.Response:
        last_exc = None
        for attempt in range(RETRY_ATTEMPTS + 1):
            try:
                resp = self._session.post(url, data=payload, timeout=DEFAULT_TIMEOUT)
                resp.raise_for_status()
                return resp
            except requests.RequestException as e:
                last_exc = e
                self._log(f'WT Live attempt {attempt + 1} failed: {e}')
                if attempt < RETRY_ATTEMPTS:
                    time.sleep(RETRY_DELAY)
        raise last_exc

    def _parse_posts(self, data: Any) -> List[SkinPost]:
        """Parse the verified get_regular response: data.list of items."""
        posts = []
        if not isinstance(data, dict):
            self._log('WT Live response is not a JSON object.')
            return posts
        if data.get('status') == 'ERR':
            self._log(f"WT Live returned an error: {data.get('msg', '?')}")
            return posts
        container = data.get('data')
        if not isinstance(container, dict):
            self._log(f'WT Live response keys: {list(data.keys())}')
            return posts
        items = container.get('list') or []
        if not isinstance(items, list):
            items = []
        for item in items:
            if not isinstance(item, dict):
                continue
            lang_group = item.get('lang_group')
            if not isinstance(lang_group, int):
                try:
                    lang_group = int(lang_group)
                except (TypeError, ValueError):
                    lang_group = 0
            if lang_group <= 0:
                continue
            file_obj = item.get('file') or {}
            if not isinstance(file_obj, dict):
                file_obj = {}
            file_name = str(file_obj.get('name') or '')
            title = ''
            if file_name:
                title = re.sub('\\.zip$', '', file_name, flags=re.I)
                title = title.replace('_', ' ').strip()
            if not title:
                title = strip_html(str(item.get('description') or ''))[:80]
            if not title:
                title = 'Untitled Skin'
            creator = ''
            author = item.get('author') or {}
            if isinstance(author, dict):
                creator = str(author.get('nickname') or author.get('nick') or '')
            thumb = ''
            images = item.get('images')
            if isinstance(images, list) and images:
                first = images[0]
                if isinstance(first, dict) and first.get('src'):
                    thumb = str(first['src'])
                    if thumb.startswith('//'):
                        thumb = f'https:{thumb}'
            dl_count = item.get('downloads') or 0
            try:
                dl_count = int(dl_count)
            except (TypeError, ValueError):
                dl_count = 0
            like_count = item.get('likes') or 0
            try:
                like_count = int(like_count)
            except (TypeError, ValueError):
                like_count = 0
            pub_date = ''
            created = item.get('created')
            if isinstance(created, (int, float)) and created > 0:
                try:
                    pub_date = datetime.fromtimestamp(created).strftime('%Y-%m-%d')
                except (OSError, ValueError):
                    pub_date = ''
            elif isinstance(created, str):
                pub_date = created
            language = str(item.get('language') or 'en')
            post_url = f'{WT_LIVE_BASE}/post/{lang_group}/{language}/'
            try:
                file_size = int(file_obj.get('size') or 0)
            except (TypeError, ValueError):
                file_size = 0
            download_url = ''
            link = file_obj.get('link')
            if isinstance(link, str) and link.startswith('http'):
                download_url = link
            description = strip_html(str(item.get('description') or ''))
            posts.append(SkinPost(post_id=str(item.get('id') or lang_group), lang_group=lang_group, title=title, creator=creator, thumbnail_url=thumb, download_count=dl_count, publication_date=pub_date, vehicle_name='', vehicle_country='', post_url=post_url, download_url=download_url, file_name=file_name, likes=like_count, file_size=file_size, description=description, pbr_ready=bool(item.get('pbr_ready')), raw_data=item))
        return posts

    def diagnose(self) -> Dict[str, Any]:
        """Run a raw diagnostic request and summarize the response shape."""
        result = {'ok': False, 'info': '', 'detail': ''}
        try:
            r = self._session.post(WT_LIVE_API, data={'content': 'camouflage', 'sort': 'created', 'page': '0'}, timeout=DEFAULT_TIMEOUT)
            result['ok'] = r.status_code == 200
            result['info'] = f"HTTP {r.status_code}, {len(r.content)} bytes, content-type={r.headers.get('content-type', '?')}"
            try:
                data = r.json()
            except json.JSONDecodeError:
                result['detail'] = 'Response is not JSON. First 400 chars: ' + r.text[:400]
                return result
            if isinstance(data, dict):
                lines = [f'Top-level keys: {list(data.keys())}']
                inner = data.get('data')
                if isinstance(inner, dict):
                    lines.append(f'data keys: {list(inner.keys())}')
                    items = inner.get('list') or []
                    lines.append(f'data.list length: {len(items)}')
                    if items:
                        lines.append(f'First item keys: {list(items[0].keys())}')
                        first = items[0]
                        lines.append('First item sample: ' + json.dumps({'lang_group': first.get('lang_group'), 'file': first.get('file'), 'images': first.get('images'), 'downloads': first.get('downloads'), 'likes': first.get('likes'), 'created': first.get('created'), 'author': first.get('author')}, ensure_ascii=False)[:1200])
                result['detail'] = '\n'.join(lines)
            else:
                result['detail'] = f'Unexpected response type: {type(data).__name__}'
        except Exception as e:
            result['info'] = f'Exception: {e}'
        return result

class ZipSkinInstaller:

    def __init__(self, userskins_dir: Path, log_callback=None, strict_duplicate_check: bool=False):
        self.userskins_dir = userskins_dir
        self._log = log_callback or (lambda msg: None)
        self.strict_duplicate_check = strict_duplicate_check

    def _duplicate_guard(self, folder_name: str) -> Optional[DownloadResult]:
        if not self.strict_duplicate_check:
            return None
        if (self.userskins_dir / folder_name).exists():
            self._log(f"Duplicate protection: '{folder_name}' already exists in UserSkins — download cancelled.")
            return DownloadResult(False, f"'{folder_name}' already exists in UserSkins — download cancelled.", installed_folders=[], error_detail='duplicate')
        return None

    def install_zip(self, zip_path: Path, base_name: str) -> DownloadResult:
        if not zip_path.exists():
            return DownloadResult(False, f'File not found: {zip_path}')
        try:
            with zipfile.ZipFile(zip_path, 'r') as zf:
                if not self._validate_zip_safety(zf):
                    return DownloadResult(False, 'Archive rejected by security checks.')
                skins = self._detect_skin_roots(zf)
                if not skins:
                    return DownloadResult(False, 'No skin content detected in archive.')
                installed = []
                for skin_name, file_paths in skins:
                    folder_name = safe_filename(skin_name or base_name)
                    target = unique_folder_path(self.userskins_dir, folder_name)
                    try:
                        target.mkdir(parents=True, exist_ok=False)
                        for member_name in file_paths:
                            self._extract_member_safe(zf, member_name, target)
                        installed.append(target.name)
                        self._log(f'Installed skin folder: {target.name}')
                    except Exception as e:
                        self._log(f"Failed to install '{folder_name}': {e}")
                        if target.exists():
                            shutil.rmtree(target, ignore_errors=True)
                        return DownloadResult(False, f"Installation failed for '{folder_name}': {e}", installed_folders=installed)
                if not installed:
                    return DownloadResult(False, 'No skins were installed.')
                return DownloadResult(True, f"Installed {len(installed)} skin(s): {', '.join(installed)}", installed_folders=installed)
        except zipfile.BadZipFile as e:
            return DownloadResult(False, f'Corrupt ZIP archive: {e}')
        except Exception as e:
            tb = traceback.format_exc()
            return DownloadResult(False, f'Unexpected error: {e}', error_detail=tb)

    def _validate_zip_safety(self, zf: zipfile.ZipFile) -> bool:
        infos = zf.infolist()
        if len(infos) > MAX_ZIP_FILES:
            self._log(f'Archive has too many files ({len(infos)} > {MAX_ZIP_FILES}).')
            return False
        total_size = sum((i.file_size for i in infos))
        if total_size > MAX_ZIP_SIZE:
            self._log(f'Archive expanded size exceeds limit ({total_size} bytes).')
            return False
        for info in infos:
            name = info.filename
            if name.startswith('/') or name.startswith('\\'):
                return False
            if '..' in Path(name).parts:
                return False
            if info.external_attr >> 16 & 40960 == 40960:
                self._log(f'Symlink detected and rejected: {name}')
                return False
        return True

    def _extract_member_safe(self, zf: zipfile.ZipFile, member: str, target_root: Path):
        member = member.replace('\\', '/').lstrip('/')
        dest = (target_root / member).resolve()
        if not str(dest).startswith(str(target_root.resolve())):
            raise ValueError(f'Unsafe extraction path: {member}')
        if member.endswith('/'):
            dest.mkdir(parents=True, exist_ok=True)
            return
        dest.parent.mkdir(parents=True, exist_ok=True)
        with zf.open(member, 'r') as src, open(dest, 'wb') as dst:
            shutil.copyfileobj(src, dst)

    def _detect_skin_roots(self, zf: zipfile.ZipFile) -> List[Tuple[str, List[str]]]:
        return self._detect_skin_roots_from_names(zf.namelist())

    def _detect_skin_roots_from_names(self, names: List[str], allow_ambiguous: bool=True) -> List[Tuple[str, List[str]]]:
        """
        Skin-root detection over a list of archive-style names (posix
        separators, '/'-terminated entries optional). Shared by the ZIP
        installer and the unpacked-folder installer. With
        allow_ambiguous=False, no fallback root is invented — used by
        the folder flow, which applies its own whole-folder fallback.
        """
        file_names = [n for n in names if not n.endswith('/')]
        if not file_names:
            return []
        norm = {n: n.replace('\\', '/') for n in file_names}
        top_dirs: Dict[str, List[str]] = {}
        root_files: List[str] = []
        for n in file_names:
            parts = norm[n].split('/')
            if len(parts) > 1:
                top_dirs.setdefault(parts[0], []).append(n)
            else:
                root_files.append(n)
        candidate_dirs = [d for d, files in top_dirs.items() if self._dir_looks_like_skin(files)]
        if len(candidate_dirs) >= 1:
            if len(top_dirs) == 1 and (not root_files):
                wrapper = candidate_dirs[0]
                inner = self._detect_skin_roots_from_dir(wrapper, file_names)
                if inner:
                    return inner
            return [(d, top_dirs[d]) for d in candidate_dirs]
        if root_files and self._files_look_like_skin(root_files):
            return [(self._guess_name_from_files(root_files), file_names)]
        if not allow_ambiguous:
            return []
        self._log('Ambiguous archive structure; installing all files under one folder.')
        return [('Skin', file_names)]

    def _detect_skin_roots_from_dir(self, wrapper: str, all_files: List[str]) -> List[Tuple[str, List[str]]]:
        prefix = wrapper + '/'
        inner_files = [f for f in all_files if f.replace('\\', '/').startswith(prefix)]
        if not inner_files:
            return []
        subdirs: Dict[str, List[str]] = {}
        root_inner: List[str] = []
        for f in inner_files:
            rel = f.replace('\\', '/')[len(prefix):]
            parts = rel.split('/')
            if len(parts) > 1:
                subdirs.setdefault(parts[0], []).append(f)
            else:
                root_inner.append(f)
        candidates = [d for d, files in subdirs.items() if self._dir_looks_like_skin(files)]
        if candidates:
            return [(d, subdirs[d]) for d in candidates]
        if root_inner and self._files_look_like_skin(root_inner):
            return [(self._guess_name_from_files(root_inner), root_inner)]
        return []

    @staticmethod
    def _files_look_like_skin(files: List[str]) -> bool:
        has_blk = any((f.lower().endswith('.blk') for f in files))
        has_tex = any((f.lower().endswith(('.dds', '.tga', '.png')) for f in files))
        return has_blk and has_tex

    def _dir_looks_like_skin(self, files: List[str]) -> bool:
        return self._files_look_like_skin(files)

    @staticmethod
    def _guess_name_from_files(files: List[str]) -> str:
        for f in files:
            if f.lower().endswith('.blk'):
                stem = Path(f).stem
                if stem.lower() != 'content':
                    return stem
        return 'Skin'

    def install_directory(self, src: Path) -> DownloadResult:
        """Install an unpacked skin folder into UserSkins."""
        if not src.is_dir():
            return DownloadResult(False, f'Not a folder: {src}')
        try:
            files = [p for p in src.rglob('*') if p.is_file()]
            if not files:
                return DownloadResult(False, 'The folder is empty.')
            if len(files) > MAX_ZIP_FILES:
                return DownloadResult(False, f'Too many files ({len(files)} > {MAX_ZIP_FILES}) — install rejected.')
            total = 0
            for p in files:
                if p.is_symlink():
                    return DownloadResult(False, f'Symlink rejected: {p.name}')
                try:
                    total += p.stat().st_size
                except OSError as e:
                    return DownloadResult(False, f'Unreadable file {p.name}: {e}')
            if total > MAX_ZIP_SIZE:
                return DownloadResult(False, f'Folder exceeds the size limit ({total / 1073741824:.1f} GB).')
            rel_of = {p: p.relative_to(src).as_posix() for p in files}
            rel_names = list(rel_of.values())
            skins = self._detect_skin_roots_from_names(rel_names, allow_ambiguous=False)
            if not skins:
                if self._files_look_like_skin(rel_names):
                    name = self._guess_name_from_files(rel_names) or src.name
                    skins = [(name, rel_names)]
                else:
                    return DownloadResult(False, 'No skin content detected — a skin needs at least one .blk config plus .dds/.tga/.png textures.')
            elif len(skins) == 1 and skins[0][0] == 'Skin':
                skins = [(self._guess_name_from_files(rel_names) or src.name, rel_names)]
            file_by_rel = {rel: p for p, rel in rel_of.items()}
            installed = []
            for skin_name, rel_paths in skins:
                folder_name = safe_filename(skin_name)
                guard = self._duplicate_guard(folder_name)
                if guard is not None:
                    return guard
                target = unique_folder_path(self.userskins_dir, folder_name)
                try:
                    target.mkdir(parents=True, exist_ok=False)
                    for rel in rel_paths:
                        self._copy_file_safe(file_by_rel[rel], target, rel)
                    installed.append(target.name)
                    self._log(f'Installed skin folder: {target.name} ({len(rel_paths)} files copied)')
                except Exception as e:
                    self._log(f"Failed to install '{folder_name}': {e}")
                    if target.exists():
                        shutil.rmtree(target, ignore_errors=True)
                    return DownloadResult(False, f"Installation failed for '{folder_name}': {e}", installed_folders=installed)
            if not installed:
                return DownloadResult(False, 'No skins were installed.')
            return DownloadResult(True, f"Installed {len(installed)} skin(s): {', '.join(installed)}", installed_folders=installed)
        except Exception as e:
            tb = traceback.format_exc()
            return DownloadResult(False, f'Unexpected error: {e}', error_detail=tb)

    def install_loose_files(self, files: List[Path]) -> DownloadResult:
        """Install a loose set of skin files (.blk + textures dropped
        as files, not inside a folder or archive)."""
        files = [p for p in files if p.is_file()]
        if not files:
            return DownloadResult(False, 'No files to install.')
        if len(files) > MAX_ZIP_FILES:
            return DownloadResult(False, f'Too many files ({len(files)} > {MAX_ZIP_FILES}) — install rejected.')
        names = [p.name for p in files]
        if not self._files_look_like_skin(names):
            return DownloadResult(False, 'Loose files need at least one .blk config plus .dds/.tga/.png textures to form a skin.')
        total = 0
        for p in files:
            if p.is_symlink():
                return DownloadResult(False, f'Symlink rejected: {p.name}')
            total += p.stat().st_size
        if total > MAX_ZIP_SIZE:
            return DownloadResult(False, f'Files exceed the size limit ({total / 1073741824:.1f} GB).')
        folder_name = safe_filename(self._guess_name_from_files(names))
        guard = self._duplicate_guard(folder_name)
        if guard is not None:
            return guard
        target = unique_folder_path(self.userskins_dir, folder_name)
        try:
            target.mkdir(parents=True, exist_ok=False)
            for p in files:
                self._copy_file_safe(p, target, p.name)
            self._log(f'Installed loose skin files into: {target.name} ({len(files)} files copied)')
            return DownloadResult(True, f'Installed skin: {target.name}', installed_folders=[target.name])
        except Exception as e:
            if target.exists():
                shutil.rmtree(target, ignore_errors=True)
            return DownloadResult(False, f'Installation failed: {e}', error_detail=traceback.format_exc())

    def _copy_file_safe(self, src: Path, target_root: Path, rel_posix: str):
        """Copy one file into target_root/rel_posix with a containment
        check (defense in depth alongside the symlink rejection)."""
        rel_posix = rel_posix.replace('\\', '/').lstrip('/')
        dest = (target_root / rel_posix).resolve()
        if not str(dest).startswith(str(target_root.resolve())):
            raise ValueError(f'Unsafe copy path: {rel_posix}')
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dest)
