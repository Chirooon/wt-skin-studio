# WT Skin Studio

A Windows app for finding, installing, and editing War Thunder skins. It can follow the vehicle selected in your hangar, so you don't have to search for it every time.

**[Download the Windows installer](../../releases/latest)**

## What you can do

- Browse WT Live, preview skins and install them straight to UserSkins. Filter for historical or anime skins.
- Open the **3D cockpit** editor, place a photo on a panel, then save it as a new skin. You can also choose **Edit cockpit** on an installed skin or use **Merge** with a matching exterior. Some aircraft don't have an editable cockpit.
- Manage both War Thunder builds. **Live game** is the default. Change it in **Settings → Install skins to**, or copy selected skins to the other build without replacing existing folders.

- Click an image in **Installed** to see it larger. Custom cockpit previews use the actual 3D model when the game files support it.
- **Settings → Performance** lets you pause skin browsing and preview rendering during a match. Vehicle detection stays on.

[See what changed](CHANGELOG.md)

## Screenshots

![Browse with the historical filter and a skin preview](docs/workbench.png)

![The 3D cockpit editor open on a Tornado IDS](docs/cockpit-editor.png)

## Install

Download the `windows-x64-setup.exe` asset from Releases and run it on Windows 10 or 11 (x64). If the game isn't detected, pick its folder in Settings. You don't need Python, Rust, or Node.js to run the app. The installer is unsigned.

## Build from source

On Windows, install Node.js 24, Python 3.12, Rust (MSVC), and Visual Studio C++ Build Tools with Windows SDK 26100. Run `./Build-Windows.ps1` from PowerShell. The installer goes in `Release`.

This is an independent project, not affiliated with Gaijin. The app reads cockpit assets from your War Thunder installation; no game assets are bundled.
