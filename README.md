# WT Skin Studio

An unofficial Windows desktop app for browsing, installing, and organizing War Thunder community skins.

**[Download v4.0.10 for Windows (x64)](https://github.com/Chirooon/wt-skin-studio/releases/download/v4.0.10/WT-Skin-Studio-4.0.10-windows-x64-setup.exe)** | [Release notes and checksums](https://github.com/Chirooon/wt-skin-studio/releases/tag/v4.0.10)

The part I'm proudest of is that **the app knows which vehicle you picked**. Switch vehicles in the War Thunder hangar and it pulls up WT Live skins for that one. No typing out the name again or digging through skins for the wrong variant.

**One known bug:** ships don't always get picked up automatically. For all three of you who play Naval: open **Choose vehicle > Naval** and pick your ship there. You can still browse and install skins for it.

- Browse WT Live by vehicle, preview the original artwork, and install to the game's UserSkins folder.
- Pick a vehicle by nation, class, or Realistic Battles battle rating.
- Import unpacked skin folders, save favorites, and pin frequently used vehicles.
- Choose **Live game** or **Dev Server** as your install target. Live is the default.
- In **Installed**, copy a selection of skin folders to the other build without overwriting existing folders. Settings also has a copy-all option and an optional switch for mirroring new installs.
- View installed skins and compatible vehicles. Permanently delete one skin or a selection.
- Use the app in English or Russian.

## Showcase

[![WT Skin Studio 4.0.6 showcase](docs/showcase-poster.jpg)](docs/showcase.mp4)

[Here's a quick look at how it works](docs/showcase.mp4). I used real WT Live skins for the demo.

## Install

Download **WT-Skin-Studio-4.0.10-windows-x64-setup.exe** from [Releases](https://github.com/Chirooon/wt-skin-studio/releases) and run it on Windows 10 or 11 (x64). The installer supports English and Russian. In the app, switch languages under **Settings → App language**.

If War Thunder isn't found automatically, choose its installation folder in Settings. Internet access is needed for WT Live and for WebView2 setup if it isn't already installed. No separate Python, Rust, or Node.js installation is needed to run the app.

The installer is unsigned. Compare the SHA-256 with `SHA256SUMS.txt` in the release assets. Do not disable Windows security tools to run it.

## Build from source

On Windows x64, install Node.js 24, Python 3.12, Rust with the MSVC toolchain, and Visual Studio C++ Build Tools with Windows SDK 26100. Run `.\Build-Windows.ps1` from PowerShell to install dependencies, build the bundled backend and app, and place the versioned installer in `Release`.

The repository includes the extracted Python backend needed to build the app. The original Python/Qt desktop program is not required.

## About

WT Skin Studio is an independent project. It is not affiliated with or endorsed by Gaijin Entertainment. The app loads War Thunder Wiki imagery and links to WT Live community content. See the accompanying third-party notices for bundled components.
