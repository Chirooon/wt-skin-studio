"""Collect upstream notice text from the installed build toolchain; no network."""
import csv, hashlib, importlib.metadata as md, io, json, os, ssl, sys, tomllib, zipfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]
build_root=Path(os.environ.get('TARMACWT_BUILD_ROOT',str(root)))
release=root/'Release'
version=json.loads((root/'src-tauri/tauri.conf.json').read_text(encoding='utf-8'))['version']
installer=release/f'TarmacWT-{version}-windows-x64-setup.exe'
if not installer.is_file(): raise SystemExit('Build or stage the current installer first.')
target=release/'Third-Party-Notices.zip'
temp=target.with_suffix('.tmp')
prefixes=('LICENSE','LICENCE','COPYING','COPYRIGHT','NOTICE','UNLICENSE','PATENTS')
index=[]; copied=set()
def entry(z,ecosystem,name,version,declared,files):
 c=0
 for src,rel in files:
  if not src.is_file(): continue
  out=f'{ecosystem}/{name.replace(chr(47),"_")}-{version}/{rel}'
  if out in copied:continue
  copied.add(out); z.writestr(out,src.read_bytes()); c+=1
 index.append((ecosystem,name,version,declared,c))
def notices(path):
 return [(x,x.name) for x in path.glob('*') if x.is_file() and x.name.upper().startswith(prefixes)]
with zipfile.ZipFile(temp,'w',compression=zipfile.ZIP_DEFLATED) as z:
 for d in sorted(md.distributions(),key=lambda d:(d.metadata.get('Name') or '').lower()):
  name=d.metadata['Name']
  paths=[(d.locate_file(f),f.name) for f in d.files or [] if '.dist-info' in str(f) and (f.name.upper().startswith(prefixes) or '/licenses/' in f.as_posix())]
  entry(z,'python-packages',name,d.version,d.metadata.get('License-Expression') or 'See package license',paths)
 entry(z,'runtime','CPython',sys.version.split()[0],'PSF and bundled components',notices(Path(sys.base_prefix)))
 for name in ('@tauri-apps/api','@tauri-apps/plugin-dialog','three'):
  d=build_root/'node_modules'/name; data=json.loads((d/'package.json').read_text(encoding='utf-8'))
  entry(z,'javascript',name,data['version'],data.get('license','See package license'),notices(d))
 bases=(*list((build_root/'.toolchain/cargo/registry/src').glob('*')),*list((Path.home()/'.cargo/registry/src').glob('*')))
 lock=tomllib.loads((root/'src-tauri/Cargo.lock').read_text(encoding='utf-8'))
 for dep in lock['package']:
  if not dep.get('source','').startswith('registry+'): continue
  n,v=dep['name'],dep['version']; folder=next((base/f'{n}-{v}' for base in bases if (base/f'{n}-{v}').is_dir()),None)
  if folder is None:
   index.append(('cargo-lock',n,v,'Source not in local Cargo cache',0)); continue
  m=tomllib.loads((folder/'Cargo.toml').read_text(encoding='utf-8')).get('package',{})
  fs=notices(folder); extra=m.get('license-file')
  if extra and (folder/extra).resolve().is_relative_to(folder.resolve()):fs.append((folder/extra,Path(extra).name))
  entry(z,'cargo-lock',n,v,m.get('license') or 'See crate license file',fs)
 z.write(root/'public/sounds/CREDITS.md','audio/CREDITS.md')
 z.write(root/'public/sounds/LICENSE.txt','audio/LICENSE.txt')
 z.write(root/'src-tauri/installer/LICENSE-Tauri.txt','installer/LICENSE-Tauri.txt')
 report=io.StringIO(); w=csv.writer(report);w.writerow(('ecosystem','component','version','declared license or status','notice files included'));w.writerows(index)
 z.writestr('COMPONENT-INVENTORY.csv',report.getvalue())
 z.writestr('README.txt',f'''TarmacWT {version} | third-party notice collection

Includes cross-platform lockfile entries and installed build-time packages;
not every entry is shipped. Local upstream notices are copied where available.
Review entries with no local notice if redistributed. This is not a legal
clearance or a definitive inventory of the shipped binary.

Python {sys.version.split()[0]}: https://docs.python.org/3.12/license.html
{ssl.OPENSSL_VERSION}: https://openssl-library.org/source/license/
PyInstaller packaging exception: https://pyinstaller.org/en/stable/license.html
NSIS: https://nsis.sourceforge.io/License
Microsoft WebView2: https://developer.microsoft.com/microsoft-edge/webview2/
Tauri: https://github.com/tauri-apps/tauri
Segoe Fluent Icons: provided by Windows, not bundled.

Vehicle imagery, flags, and class icons come from War Thunder services at
runtime. WT Live content is not included in the installer. Rights remain with
their respective owners.
''')
with zipfile.ZipFile(temp) as z: assert z.testzip() is None

temp.replace(target)
(release/'SHA256SUMS.txt').write_text(''.join(f'{hashlib.sha256(p.read_bytes()).hexdigest()} *{p.name}\n' for p in (installer,target)),encoding='ascii')
print(f'Notice archive: {len(index)} inventory entries; {len(copied)} upstream notice files')
