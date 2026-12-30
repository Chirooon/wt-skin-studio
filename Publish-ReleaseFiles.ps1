param([Parameter(Mandatory=$true)][string]$Installer)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$cfg=Get-Content -LiteralPath 'src-tauri/tauri.conf.json' -Raw | ConvertFrom-Json
if($cfg.version -notmatch '^[0-9]+\.[0-9]+\.[0-9]+$'){throw 'Expected a stable three-part build version.'}
$expected=$cfg.productName+'_'+$cfg.version+'_x64-setup.exe'
$source=Get-Item -LiteralPath $Installer -ErrorAction Stop
if($source.Name -ne $expected){throw "The installer must match the configured version: $expected"}
$targetRoot=if($env:CARGO_TARGET_DIR){$env:CARGO_TARGET_DIR}else{Join-Path $PSScriptRoot 'src-tauri\target'}
$app=Get-Item -LiteralPath (Join-Path $targetRoot 'release\wt-skin-studio.exe')
$engineHash=(Get-FileHash -LiteralPath $source.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
$appHash=(Get-FileHash -LiteralPath $app.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
$stage=Join-Path $PSScriptRoot ('.build\custom-setup-'+(Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $stage -Force|Out-Null
$versionInfo=Join-Path $stage 'BuildInfo.cs'
$ver=$cfg.version
@"
using System.Reflection;
[assembly: AssemblyTitle("TarmacWT Setup")]
[assembly: AssemblyProduct("TarmacWT")]
[assembly: AssemblyCompany("TarmacWT")]
[assembly: AssemblyDescription("TarmacWT custom installer")]
[assembly: AssemblyVersion("$ver.0")]
[assembly: AssemblyFileVersion("$ver.0")]
internal static class BuildInfo {
 public const string Version="$ver";
 public const string EngineHash="$engineHash";
 public const string AppHash="$appHash";
}
"@ | Set-Content -LiteralPath $versionInfo -Encoding utf8
$sourceFile=Join-Path $PSScriptRoot 'src-tauri\installer\CustomSetup.cs'
$csc='C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$logo=Join-Path $PSScriptRoot 'public\tarmac.png'
$icon=Join-Path $PSScriptRoot 'src-tauri\icons\tarmac.ico'
$manifest=Join-Path $PSScriptRoot 'src-tauri\installer\CustomSetup.manifest'
$filename='TarmacWT-'+$ver+'-windows-x64-setup.exe'
$candidate=Join-Path $stage $filename
& $csc /nologo /target:winexe /platform:anycpu /optimize+ /codepage:65001 /reference:System.dll /reference:System.Core.dll /reference:System.Drawing.dll /reference:System.Windows.Forms.dll "/win32icon:$icon" "/win32manifest:$manifest" "/resource:$logo,TarmacWT.Logo" "/resource:$($source.FullName),TarmacWT.Engine" "/out:$candidate" $sourceFile $versionInfo
if($LASTEXITCODE -ne 0){throw 'Custom setup compile failed.'}
$qa=Join-Path $stage 'qa'
$p=Start-Process -FilePath $candidate -ArgumentList @('--selftest',('"' + $qa + '"')) -WindowStyle Hidden -Wait -PassThru
if($p.ExitCode -ne 0){if(Test-Path (Join-Path $qa 'selftest.txt')){Get-Content (Join-Path $qa 'selftest.txt')};throw 'Custom setup self-test failed.'}
if((Get-Content -LiteralPath (Join-Path $qa 'selftest.txt') -Raw) -notmatch '^PASS:'){throw 'Setup self-test result missing.'}
$deliver=Join-Path $PSScriptRoot 'Release'
New-Item -ItemType Directory -Force -Path $deliver | Out-Null
$out=Join-Path $deliver $filename
Copy-Item -LiteralPath $candidate -Destination $out -Force
$hash=(Get-FileHash -Algorithm SHA256 -LiteralPath $out).Hash.ToLowerInvariant()
if($hash -ne (Get-FileHash -Algorithm SHA256 -LiteralPath $candidate).Hash.ToLowerInvariant()){throw 'Installer hash mismatch'}
($hash+' *'+[IO.Path]::GetFileName($out)) | Set-Content -LiteralPath (Join-Path $deliver 'SHA256SUMS.txt') -Encoding Ascii
($hash+' *'+[IO.Path]::GetFileName($out)) | Set-Content -LiteralPath ($out+'.sha256.txt') -Encoding Ascii
Copy-Item -LiteralPath (Join-Path $qa 'update.png') -Destination (Join-Path $deliver 'TarmacWT-Setup-Preview.png') -Force
Write-Host "Custom setup QA: $qa"
Get-Item -LiteralPath $out
