param([switch]$NoLaunch)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$project=$PWD.Path
$vswhere=Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$vs=(& $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 Microsoft.VisualStudio.Component.Windows11SDK.26100 -property installationPath | Select-Object -First 1)
if(-not $vs){throw 'MSVC or Windows SDK is missing.'}
$dev=Join-Path $vs 'Common7\Tools\VsDevCmd.bat'
$envScript='call "'+$dev+'" -no_logo -arch=x64 -host_arch=x64 && set'
$allowed=@('PATH','LIB','LIBPATH','INCLUDE','ExtensionSdkDir','WindowsSdkDir','WindowsSDKVersion','UniversalCRTSdkDir','UCRTVersion','WindowsSdkBinPath','WindowsSdkVerBinPath','VCINSTALLDIR','VCToolsInstallDir','VCToolsRedistDir','VCToolsVersion','VSINSTALLDIR','VisualStudioVersion')
foreach($line in (& $env:ComSpec /d /c $envScript)){
    $i=$line.IndexOf('=')
    if($i -le 0){continue}
    $name=$line.Substring(0,$i)
    if($allowed -contains $name){[Environment]::SetEnvironmentVariable($name,$line.Substring($i+1),'Process')}
}
$localCargo=Join-Path $project '.toolchain\cargo'
if(Test-Path (Join-Path $localCargo 'bin\cargo.exe')){
    $env:CARGO_HOME=$localCargo
    $env:RUSTUP_HOME=Join-Path $project '.toolchain\rustup'
    $env:PATH=(Join-Path $env:CARGO_HOME 'bin')+';'+$env:PATH
}
Write-Host "Compiler: $((Get-Command link.exe -ErrorAction Stop).Source)"
Write-Host "SDK: $((Get-Command rc.exe -ErrorAction Stop).Source)"
$cfg=Get-Content -LiteralPath 'src-tauri/tauri.conf.json' -Raw | ConvertFrom-Json
$bundle=Join-Path $project 'src-tauri\target\release\bundle\nsis'
$bundleName=$cfg.productName+'_'+$cfg.version+'_x64-setup.exe'
$expected=Join-Path $bundle $bundleName
$began=Get-Date
# Public binaries must not contain the Windows account's build paths.
$profilePath=[Environment]::GetFolderPath('UserProfile')
if(-not $profilePath){throw 'Could not resolve the Windows profile for path remapping.'}
$remap="--remap-path-prefix=$profilePath=/build"
if($env:CARGO_ENCODED_RUSTFLAGS){
    $env:CARGO_ENCODED_RUSTFLAGS += [string][char]31 + $remap
} elseif($env:RUSTFLAGS){
    if($profilePath.Contains(' ')){throw 'Use CARGO_ENCODED_RUSTFLAGS rather than RUSTFLAGS for a profile path containing spaces.'}
    $env:RUSTFLAGS += ' '+$remap
} else {
    $env:CARGO_ENCODED_RUSTFLAGS=$remap
}
# The release bundle must not include personal local sound assets.
Remove-Item Env:WT_STUDIO_LOCAL_SOUNDS -ErrorAction SilentlyContinue
& npm.cmd run tauri build
if($LASTEXITCODE -ne 0){throw "Tauri build exit code: $LASTEXITCODE"}
$installer=Get-Item -LiteralPath $expected -ErrorAction Stop
if($installer.LastWriteTime -lt $began.AddSeconds(-3)){throw 'Installer is stale, refusing to publish an old build.'}
$setup=& (Join-Path $project 'Publish-ReleaseFiles.ps1') -Installer $installer.FullName
$release=Join-Path $project 'src-tauri\target\release'
$desktop=Join-Path $release 'wt-skin-studio.exe'
if(-not (Test-Path -LiteralPath $desktop)){throw 'The desktop executable was not found.'}
Get-Item -LiteralPath $setup.FullName,$desktop | Format-Table Name,Length,LastWriteTime
if($NoLaunch){return}
$app=Start-Process -FilePath $desktop -WorkingDirectory $release -PassThru
Start-Sleep -Seconds 6
$app.Refresh()
if($app.HasExited){throw "Desktop app exited immediately: $($app.ExitCode)"}
$app|Format-Table ProcessName,Id,MainWindowTitle
