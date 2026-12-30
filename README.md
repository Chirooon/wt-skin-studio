# TarmacWT

<img src="public/tarmac.svg" width="88" height="88" alt="TarmacWT logo">

**Skins & Cockpits for War Thunder**

**WT Skin Studio is now TarmacWT.** I’m wrapping up the project with **4.5.0**, the last version I’ll publish.

**[Download TarmacWT 4.5.0 for Windows x64](https://github.com/Chirooon/wt-skin-studio/releases/download/v4.5.0/TarmacWT-4.5.0-windows-x64-setup.exe)** · [Final release notes](https://github.com/Chirooon/wt-skin-studio/releases/tag/v4.5.0)

## A note from me

I started WT Skin Studio because I wanted an easier way to try out skins in War Thunder. Somewhere along the way I ended up working on how to fit a tiny photo between the gauges in a cockpit. I loved that part.

I’m still curious, though. What did you put in there? I like to think at least one of you flew into battle with a picture of your cat on the dash.

I’ve had a lot of fun building TarmacWT, and I’m happy to leave it here. Thanks to everyone who told me when something broke or showed me a skin they made. And if you just used it quietly and we never spoke, I’m glad you were here too.

See you in the skies.

— [Chirooon](https://github.com/Chirooon)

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

If there’s a feature you always wanted, feel free to build it. You’re welcome to change TarmacWT however you like and share your version. **If you republish the project or a modified version, please credit me and link back to the original project.** A visible line like this will do.

> Based on [WT Skin Studio](https://github.com/Chirooon/wt-skin-studio) by [Chirooon](https://github.com/Chirooon).

This permission covers my work on TarmacWT. Third-party components, community skins and game assets retain their own terms. See the [sound credits](public/sounds/CREDITS.md) and the third-party notices included with the release.

## Build from source

On Windows x64, install Node.js 24, Python 3.12, Rust with the MSVC toolchain, and Visual Studio C++ Build Tools with Windows SDK 26100. Run `./Build-Windows.ps1` from PowerShell in the project root. The installer goes in `Release`.

Run `npm test` for the frontend and `.venv/Scripts/python.exe -B -m unittest discover -s backend` for the backend.

TarmacWT is an independent community project. It has no affiliation with Gaijin. The installer reads aircraft and cockpit models from your own game files.
