param([Parameter(Mandatory=$true)][string]$Installer)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$cfg=Get-Content -LiteralPath 'src-tauri/tauri.conf.json' -Raw | ConvertFrom-Json
if($cfg.version -notmatch '^[0-9]+\.[0-9]+\.[0-9]+$'){throw 'Expected a stable three-part build version.'}
$expected=$cfg.productName+'_'+$cfg.version+'_x64-setup.exe'
$source=Get-Item -LiteralPath $Installer -ErrorAction Stop
if($source.Name -ne $expected){throw "The installer must match the configured version: $expected"}
$deliver=Join-Path $PSScriptRoot 'Release'
New-Item -ItemType Directory -Force -Path $deliver | Out-Null
$out=Join-Path $deliver ('WT-Skin-Studio-'+$cfg.version+'-windows-x64-setup.exe')
Copy-Item -LiteralPath $source.FullName -Destination $out -Force
$hash=(Get-FileHash -Algorithm SHA256 -LiteralPath $out).Hash.ToLowerInvariant()
if($hash -ne (Get-FileHash -Algorithm SHA256 -LiteralPath $source.FullName).Hash.ToLowerInvariant()){throw 'Installer hash mismatch'}
($hash+' *'+[IO.Path]::GetFileName($out)) | Set-Content -LiteralPath (Join-Path $deliver 'SHA256SUMS.txt') -Encoding Ascii
Get-Item -LiteralPath $out
