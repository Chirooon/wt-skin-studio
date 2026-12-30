# TarmacWT setup

Build with the Tauri CLI pinned in package-lock.json. The template and version detection code are adapted from the MIT-licensed Tauri Windows NSIS bundle shipped with that CLI. Keep the upstream installer and its generated includes in sync when upgrading the CLI. The generated NSIS files under target are build output.

- installer.nsi keeps Tauri's files, registration, WebView2, shortcut, and uninstall steps. The original uninstall and application keys locate existing WT Skin Studio installations. The new display name is TarmacWT.
- maintenance.nsh detects installed versions and handles the existing uninstaller. maintenance-ui.nsh shows the version comparison, repair options and downgrade choices. In-place updates replace the app files. The passive updater uses /P /UPDATE /R.
- tarmac.nsh supplies the English and Russian text. wizard.nsh styles the native wizard controls. The sidebar is a 3× bitmap sized for a 164 by 314 pixel area. The header uses a 3× bitmap for the 150 by 57 pixel header area.

## Custom setup window

`CustomSetup.cs` and `CustomSetup.manifest` provide the borderless charcoal/ivory setup experience. `Publish-ReleaseFiles.ps1` compiles the window with the selected logo and the unchanged NSIS package embedded as a hash-verified resource. Distribute the resulting `Release/TarmacWT-<version>-windows-x64-setup.exe`, not the raw engine under `target/release/bundle/nsis`.

Interactive install, update, repair and removal use the custom screens and invoke the existing installation engine only after the user acts. The /S command line is forwarded unchanged; /P and /UPDATE invoke the embedded engine silently with a custom progress surface, preserving /R and /D. User settings and skins are not removed during installation. A manually initiated uninstall keeps settings; Windows' registered uninstaller remains the NSIS engine. Language selection is offered through the setup header. The build hashes the package and generates actual WinForms screenshots in `.build/custom-setup-*/qa`, including fresh install, update, repair, progress, completion, uninstall confirmation and failure, plus Russian layouts and header/control interaction checks.

This setup uses Windows' built-in .NET Framework 4.x and existing NSIS installation logic. The build self-test never performs a real installation. For 4.5.1 QA, an isolated NSIS fixture with a unique registry identity and install directory verified fresh install, in-place update with spaced paths and uninstall using the real packaged app and backend. The original installed app and its registry values remained unchanged. Test on a clean Windows machine before publishing a release.