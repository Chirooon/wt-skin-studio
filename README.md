# WT Skin Studio

An unofficial Windows app for browsing and installing War Thunder community skins.

## Showcase

[![15-second WT Skin Studio showcase](docs/showcase.gif)](docs/showcase.mp4)

[Open the MP4](docs/showcase.mp4) · [Browse skins](docs/browse.png) · [Choose a vehicle](docs/vehicle-picker.png) · [Installed library](docs/installed.png)

*The actual 4.0.5 interface, rendered with example data.*

- Detects the selected vehicle when the game reports its ID. Pick a vehicle manually when it doesn't.
- Browse WT Live by vehicle, preview skins, and install to the game's UserSkins folder.
- Import compatible ZIPs or unpacked skins. Save favorite skins, pin vehicles, and reopen recent vehicles.

## Install

Open the [Releases](../../releases) page and download the latest Windows x64 setup from **Assets**. For 4.0.5, choose **WT-Skin-Studio-4.0.5-windows-x64-setup.exe**, not the source archive.

1. Run the setup on Windows 10 or 11 (x64). It installs for your Windows user. No Python, Rust or Node.js installation is needed.
2. Open WT Skin Studio. If the game folder isn't found, select the folder containing the game in Settings.
3. Pick a vehicle, choose a compatible skin, and use its install button. Select the custom camouflage in War Thunder.

Internet access is needed for WT Live and for WebView2 setup if that runtime is missing. War Thunder is not included. The 4.0.5 preview installer is unsigned; see the [Microsoft SmartScreen guidance](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation). Don't disable Windows security tools to install it.

## Known limitations

Some vessels do not report a vehicle ID in the hangar; use **Choose vehicle > Naval** and confirm the nation. The app depends on availability of WT Live and the War Thunder Wiki. For a bug report, note the app version and vehicle variant, and redact personal paths or account information from screenshots and logs.

## About

WT Skin Studio is an independent project. It is not affiliated with or endorsed by Gaijin Entertainment. The app displays vehicle imagery, flags, and class icons served by War Thunder's wiki services and links to community content hosted on WT Live. The installer does not include game files or downloaded skins. War Thunder and its artwork belong to the relevant rights holders. See the accompanying third-party notices for bundled components.

## Build from source

On Windows x64, install Node.js 24, Python 3.12, Rust with the MSVC toolchain,
and Visual Studio C++ Build Tools with Windows SDK 26100. Run this from the repository root:

```powershell
powershell -NoProfile -File .\Build-Windows.ps1
```

Find the versioned setup in `Release`. The included `backend/legacy_core.py`
is the compatibility backend used by the app; the previous standalone GUI
is not part of this source distribution. For checks, run
`.venv\Scripts\python.exe -B backend\test_worker.py -q` and
`node --test src/vehicle-picker.test.mjs`.
