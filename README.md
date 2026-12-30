# TarmacWT

<img src="public/tarmac.svg" width="88" height="88" alt="TarmacWT logo">

**Skins & Cockpits for War Thunder**

**WT Skin Studio is now TarmacWT. Version 4.5.0 is the final release.**

I started WT Skin Studio to make it easier to find and install War Thunder skins. I especially enjoyed building the cockpit editor. There’s something special about seeing a photo you picked sitting beside the instruments in a plane you fly all the time.

It’s been a pleasure working on TarmacWT, and this feels like the right time to wrap it up. Thank you to everyone who shared a skin, reported a bug, or simply gave Studio a try. I hope you have as much fun making your vehicles your own as I had building TarmacWT.

— [Chirooon](https://github.com/Chirooon)

**[Download TarmacWT 4.5.0 for Windows x64](https://github.com/Chirooon/wt-skin-studio/releases/download/v4.5.0/TarmacWT-4.5.0-windows-x64-setup.exe)** · [Final release notes](https://github.com/Chirooon/wt-skin-studio/releases/tag/v4.5.0)

TarmacWT is a free desktop app for browsing community skins for aircraft, tanks and other vehicles. Compare liveries side by side, turn a plane over in 3D to check the paint under its wings, or place up to four photos in a supported cockpit.

## Browse skins and preview aircraft

Open **Browse** to find skins on [WT Live](https://live.warthunder.com/). TarmacWT can follow your hangar selection, or you can pick a vehicle yourself. Choose **Compare** to put two galleries side by side.

Select **3D preview** in Browse or Installed. Drag to turn the aircraft, scroll to zoom, or choose **Bottom** to check how the paint lines up under the wings. From the viewer you can download the skin or open the cockpit editor.

The first preview of a WT Live skin downloads a temporary copy. TarmacWT reads the model from your War Thunder installation. Preview support depends on the aircraft and its textures. Lighting and material effects can look different in the game.

![TarmacWT gallery with public community skins](docs/browse.png)

![Skin details in the current TarmacWT workbench](docs/workbench.png)

*Screenshots show the final interface with public WT Live listings, not a personal skin library.*

## Put a photo in the cockpit

1. Choose **Edit cockpit** on a supported aircraft skin.
2. Select **Add photo** and pick a PNG, JPG, WebP or AVIF file. Click a panel to place it.
3. Drag the photo into position and adjust its size, angle, frame and wear. Repeat for up to four photos.
4. Click the **×** beside a filename to remove that photo. This also works if you picked the wrong file and haven’t placed it yet.
5. Choose **Save cockpit skin**. You can reopen saved layers from **Installed** to make changes later.

TarmacWT keeps the original photos in the skin folder for editing. Check its contents before sharing. Photos already baked into an older texture have no separate layer to remove.

[See the earlier 3D cockpit editor demonstration](docs/cockpit-editor.png).

## Install and manage skins

Run the unsigned TarmacWT installer on Windows 10 or 11 (x64). The custom installer detects existing WT Skin Studio installations and updates the app in place.

![TarmacWT custom installer](docs/setup.png)

If TarmacWT misses your War Thunder installation, select the game folder in **Settings**. The installer includes the app’s Python backend.

TarmacWT installs skins in the Live game’s `UserSkins` folder by default. You can switch to Dev or copy skins between builds. In **Installed**, filter by vehicle or source and sort by size. Check the build and folder names before confirming removal, since TarmacWT deletes the whole selected folder.

Use **About → Preview New Year** to try the greeting. Previewing it keeps the automatic first launch greeting for 2027 available.

## Make your own version

You’re welcome to modify TarmacWT however you like and publish your own version. **If you republish the project or a modified version, credit the original project and its author.** Please include a visible credit like this in your publication and link back to this repository.

> Based on [WT Skin Studio](https://github.com/Chirooon/wt-skin-studio) by [Chirooon](https://github.com/Chirooon).

This permission covers my work on TarmacWT. Third-party components, community skins and game assets retain their own terms. See the [sound credits](public/sounds/CREDITS.md) and the third-party notices included with the release.

## Build from source

On Windows x64, install Node.js 24, Python 3.12, Rust with the MSVC toolchain, and Visual Studio C++ Build Tools with Windows SDK 26100. Run `./Build-Windows.ps1` from PowerShell in the project root. The installer goes in `Release`.

Run `npm test` for the frontend and `.venv/Scripts/python.exe -B -m unittest discover -s backend` for the backend.

TarmacWT is an independent community project. It has no affiliation with Gaijin. The installer reads aircraft and cockpit models from your own game files.
