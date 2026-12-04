$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$tc=Join-Path $PWD '.toolchain'
if(Test-Path (Join-Path $tc 'cargo/bin/cargo.exe')){
    $env:CARGO_HOME=Join-Path $tc 'cargo'
    $env:RUSTUP_HOME=Join-Path $tc 'rustup'
    $env:PATH=(Join-Path $env:CARGO_HOME 'bin')+';'+$env:PATH
}
function Check($what) { if($LASTEXITCODE -ne 0){ throw "$what failed (exit $LASTEXITCODE)" } }
$py=Join-Path $PWD '.venv/Scripts/python.exe'
if(-not (Test-Path $py)){
    $base=(Get-Command python.exe).Source
    & $base -m venv .venv; Check 'Python environment'
}
& $py -m pip --disable-pip-version-check install -r backend/requirements.txt; Check 'Python packages'
New-Item -ItemType Directory -Force -Path src-tauri/binaries,.build | Out-Null
& $py -m PyInstaller --noconfirm --clean --onefile --console --name wt-backend-x86_64-pc-windows-msvc --workpath .build/pyinstaller --specpath .build --distpath src-tauri/binaries backend/worker.py
Check 'Python backend compile'
npm.cmd ci --no-audit --no-fund; Check 'Node packages'
& (Join-Path $PSScriptRoot 'Finish-Windows.ps1') -NoLaunch
