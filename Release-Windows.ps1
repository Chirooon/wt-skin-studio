param([switch]$NoLaunch)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$py=Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if(-not (Test-Path -LiteralPath $py)){throw 'Set up the Python build environment using Build-Windows.ps1 first.'}
& $py backend/test_worker.py -q
if($LASTEXITCODE -ne 0){throw 'Backend tests failed.'}
$bin=Join-Path $PSScriptRoot 'src-tauri\binaries\wt-backend-x86_64-pc-windows-msvc.exe'
$source=Get-ChildItem -LiteralPath 'backend' -Filter '*.py' -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if(-not (Test-Path -LiteralPath $bin) -or $source.LastWriteTime -gt (Get-Item -LiteralPath $bin).LastWriteTime){
    & $py -m PyInstaller --noconfirm --onefile --console --name wt-backend-x86_64-pc-windows-msvc --workpath .build/pyinstaller --specpath .build --distpath src-tauri/binaries backend/worker.py
    if($LASTEXITCODE -ne 0){throw 'Python packaging failed.'}
}
& (Join-Path $PSScriptRoot 'Finish-Windows.ps1') -NoLaunch:$NoLaunch
