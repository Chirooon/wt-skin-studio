# WT Skin Studio

**[Download 4.5.0 for Windows x64](https://github.com/Chirooon/wt-skin-studio/releases/download/v4.5.0/WT-Skin-Studio-4.5.0-windows-x64-setup.exe)** · [Final release notes](RELEASE-NOTES.md) · [Changelog](CHANGELOG.md)

It’s been a pleasure building WT Skin Studio. What started as a way to find and install War Thunder skins grew into a project where you can turn a plane over to check the paint under its wings, then climb inside and put a photo beside the instruments.

**4.5.0 is my final release.** I’m happy with where Studio has landed, and this feels like the right time to wrap up development. Thank you to everyone who tried a build, reported a bug or shared what you made.

## Try a skin on your aircraft

Open **Browse** to find skins on [WT Live](https://live.warthunder.com/). Studio can follow your hangar selection, or you can pick a vehicle yourself. Choose **Compare** to put two galleries side by side.

Select **3D preview** in Browse or Installed. Drag to turn the aircraft, scroll to zoom, or choose **Bottom** to check how the paint lines up under the wings. From the viewer you can download the skin or open the cockpit editor.

The first preview of a WT Live skin downloads a temporary copy. Studio reads the model from your War Thunder installation. Preview support depends on the aircraft and its textures. Lighting and material effects can look different in the game.

![Browsing WT Live skins in Studio](docs/workbench.png)

## Put a photo in the cockpit

1. Choose **Edit cockpit** on a supported aircraft skin.
2. Select **Add photo** and pick a PNG, JPG, WebP or AVIF file. Click a panel to place it.
3. Drag the photo into position and adjust its size, angle, frame and wear. Repeat for up to four photos.
4. Click the **×** beside a filename to remove that photo. This also works if you picked the wrong file and haven’t placed it yet.
5. Choose **Save cockpit skin**. You can reopen saved layers from **Installed** to make changes later.

Studio keeps the original photos in the skin folder for editing. Check its contents before sharing. Photos already baked into an older texture have no separate layer to remove.

![Photo placement in the 3D cockpit editor](docs/cockpit-editor.png)

## Install and manage skins

Run the unsigned installer on Windows 10 or 11 (x64). If Studio misses your War Thunder installation, select the game folder in **Settings**. The installer includes the app’s Python backend.

Studio installs skins in the Live game’s `UserSkins` folder by default. You can switch to Dev or copy skins between builds. In **Installed**, filter by vehicle or source and sort by size. Check the build and folder names before confirming removal, since Studio deletes the whole selected folder.

## Make your own version

You’re welcome to modify WT Skin Studio however you like and publish your own version. **If you republish the project or a modified version, credit the original project and its author.** Please include a visible credit like this in your publication and link back to this repository.

> Based on [WT Skin Studio](https://github.com/Chirooon/wt-skin-studio) by [Chirooon](https://github.com/Chirooon).

This permission covers my work on WT Skin Studio. Third-party components, community skins and game assets retain their own terms. See the [sound credits](public/sounds/CREDITS.md) and the third-party notices included with the release.

## Build from source

On Windows x64, install Node.js 24, Python 3.12, Rust with the MSVC toolchain, and Visual Studio C++ Build Tools with Windows SDK 26100. Run `./Build-Windows.ps1` from PowerShell in the project root. The installer goes in `Release`.

Run `npm test` for the frontend and `.venv/Scripts/python.exe -B -m unittest discover -s backend` for the backend.

WT Skin Studio is an independent community project. It has no affiliation with Gaijin. The installer reads aircraft and cockpit models from your own game files.
