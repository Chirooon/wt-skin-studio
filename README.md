# WT Skin Studio

A Windows app for finding, installing, and editing War Thunder skins. It can follow the vehicle selected in your hangar so you don't have to search for it every time.

**[Download the Windows installer](../../releases/latest)** · [See what changed](CHANGELOG.md)

## 3D cockpit loading comparison

[![Watch the Tornado cockpit loading comparison](docs/cockpit-loading-comparison.jpg)](https://github.com/Chirooon/wt-skin-studio/releases/download/v4.2.0/cockpit-loading-comparison.mp4)

[Watch the side-by-side video in English](https://github.com/Chirooon/wt-skin-studio/releases/download/v4.2.0/cockpit-loading-comparison.mp4). In this Tornado IDS MFG test, the first open went from **27.4 to 17.1 seconds**, and reopening went from **3.9 to 2.5 seconds**. The video shows the original 4.1.12 and 4.1.13 test builds. The faster loader is included in 4.2.0.

Timings are from one PC and one aircraft. Neither run was in a match. War Thunder was connected in the hangar for the first build and disconnected for the second.

## What you can do

- Browse WT Live, preview skins, and install them straight to UserSkins. Filter for historical or anime skins.
- Open the **3D cockpit** editor and put up to four photos on real cockpit panels. Edit a skin directly or use **Merge** with a matching exterior. Not every aircraft has an editable cockpit.
- Click a skin image in **Installed** to see it larger. Supported cockpit skins can show a screenshot from the 3D editor.
- Install to War Thunder Live or Dev, or copy skins between them without replacing existing folders. Live is the default.
- In **Settings → Performance**, pause browsing and previews while in a match. Vehicle detection stays on.

## Screenshots

![Browse with the historical filter and a skin preview](docs/workbench.png)

![The 3D cockpit editor open on a Tornado IDS](docs/cockpit-editor.png)

## Install

Download the `windows-x64-setup.exe` asset from Releases and run it on Windows 10 or 11 (x64). If the game isn't detected, pick its folder in Settings. You don't need Python, Rust, or Node.js to run the app. The installer is unsigned.

## Build from source

On Windows, install Node.js 24, Python 3.12, Rust (MSVC), and Visual Studio C++ Build Tools with Windows SDK 26100. Run `./Build-Windows.ps1` from PowerShell. The installer goes in `Release`.

This is an independent project, not affiliated with Gaijin. The app reads cockpit assets from your War Thunder installation; no game assets are bundled.
