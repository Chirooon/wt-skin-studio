# TarmacWT

<img src="public/tarmac.svg" width="88" height="88" alt="TarmacWT logo">

**Skins & Cockpits for War Thunder**

**WT Skin Studio is now TarmacWT.** I’m wrapping up the project with **4.5.0**, the last version I’ll publish.

**[Download TarmacWT 4.5.0 for Windows x64](https://github.com/Chirooon/wt-skin-studio/releases/download/v4.5.0/TarmacWT-4.5.0-windows-x64-setup.exe)** · [Final release notes](https://github.com/Chirooon/wt-skin-studio/releases/tag/v4.5.0)

## A note from me

I started WT Skin Studio because I wanted an easier way to try out skins in War Thunder. Somewhere along the way I ended up working on how to fit a tiny photo between the gauges in a cockpit. I loved that part.

I’ve had a lot of fun building TarmacWT, and I’m happy to leave it here. Thanks to everyone who told me when something broke and helped me improve this project. And if you just used it quietly and we never spoke, I’m glad you were here too.

See you in the battle.

— [Chirooon](https://github.com/Chirooon)

## Getting started

TarmacWT lets you browse [WT Live](https://live.warthunder.com/), try out skins in 3D and add your own photos to supported cockpits.

- TarmacWT should find your War Thunder installation automatically. If it doesn’t, select your War Thunder folder under **Settings → Game folders → Choose folder**.
- If TarmacWT can’t see your vehicle, check [localhost:8111](http://localhost:8111/) while you’re in the hangar. If the page is blank or the vehicle name is missing, restart War Thunder, return to the hangar and click **Check again** in TarmacWT.

![TarmacWT gallery with public community skins](docs/browse.png)

![Skin details in the current TarmacWT workbench](docs/workbench.png)

*Screenshots show the final interface with public WT Live listings.*

## Make your own version

If there’s a feature you always wanted, feel free to build it. You’re welcome to change TarmacWT however you like and share your version. **If you republish the project or a modified version, please credit me and link back to the original project.** A visible line like this will do.

> Based on [WT Skin Studio](https://github.com/Chirooon/wt-skin-studio) by [Chirooon](https://github.com/Chirooon).

This permission covers my work on TarmacWT. Third-party components, community skins and game assets retain their own terms. See the [sound credits](public/sounds/CREDITS.md) and the third-party notices included with the release.

<details>
<summary>Build from source</summary>

On Windows x64, install Node.js 24, Python 3.12, Rust with the MSVC toolchain, and Visual Studio C++ Build Tools with Windows SDK 26100. Run `./Build-Windows.ps1` from PowerShell in the project root. The installer goes in `Release`.

Run `npm test` for the frontend and `.venv/Scripts/python.exe -B -m unittest discover -s backend` for the backend.

</details>

TarmacWT is an independent community project. It has no affiliation with Gaijin. The installer reads aircraft and cockpit models from your own game files.
