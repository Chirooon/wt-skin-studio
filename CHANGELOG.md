# TarmacWT changelog

## 4.5.0 · Final release (2026-12-30)

- WT Skin Studio is now TarmacWT: folded-layer logo, warm charcoal/ivory theme and a fully custom dark Windows installer.
- Setup supports new install, in-place update and repair; verified GitHub updates are included.
- Added a New Year’s Easter egg.
- Each cockpit photo now has an × beside its filename. Remove a misplaced photo or cancel an upload before placement. The other photos keep their adjustments.
- Switching photos while one still needs placement keeps Add photo disabled until you place or remove it.
- This final release brings the 3D aircraft viewer, gallery comparison and cockpit controls together. See the [release notes](RELEASE-NOTES.md) for highlights since 4.2.0.

## 4.4.3 · Full aircraft previews

- Open a skin in Browse or Installed and select **3D preview**. Drag to rotate, scroll to zoom, or use a preset view to inspect the wings and underside. The first preview of a WT Live skin downloads the archive temporarily; reopening a recent preview reuses its paint and model whenever possible. Loading now shows smoother progress and the actual preparation stage. Download the skin or open the cockpit editor directly from the 3D preview.
- Incomplete skin packs can still be imported when usable files remain. Missing exterior textures fall back to the original game paint where available.
- Delete entire selected skin folders, including manually installed, incomplete and empty folders. Review every folder, the game build and total size first. Missing preview textures are highlighted.
- If the game connects without a vehicle, open **localhost:8111** from Browse. Restart War Thunder if the vehicle is missing there, then choose **Check again**.
- Listen to the new download, success and error cues in Settings. The Windows setup wizard also has new welcome, progress and finish screens.

Aircraft previews require a matching local model and supported exterior textures. Studio uses its own lighting. Tanks are outside this release.

## 4.3.0: Browse, compare and organize skins

- Browse all vehicles while waiting for the hangar. The gallery expands to use the whole window when you close a preview.
- Compare two skins side by side. Use the thumbnails or arrow keys to browse photos, and double-click an enlarged image to zoom.
- Search Installed and Favorites with Ctrl+K. Filter by vehicle or source, sort by size and select a range with Shift-click.
- Every removal now shows the target build and filenames before permanently deleting anything. Browse only offers removal for installations linked to the WT Live post.

## 4.2.1: Downloads and image previews (2026-12-21)

- Skin downloads no longer fail on broken characters in a post title.
- Temporary download failures are retried. Invalid or unavailable downloads show a clearer message.
- Open a preview to zoom with the mouse wheel or rotate it 90 degrees.

## 4.2.0: More photos, faster cockpits (2026-12-19)

- Add several photos to one cockpit and adjust each one separately. Enlarge a cockpit screenshot in Installed to see the uploaded photo in the corner.
- In Installed, reopen a cockpit to edit your saved photos, add more, or start over. Saving updates the same skin and keeps its exterior.
- Small photos get a crisper export without increasing the texture size. For older, baked-in photos, choose Start new or Add more photos. Edit existing only appears when there are saved photo layers.
- Edit cockpit from Browse installs only the finished skin. Large 3D cockpits load faster without reducing texture quality. Browse includes the Spectre 35 vehicles.

## 4.1.8: Better cockpit previews and match settings (2026-12-16)

- Installed and Merge show screenshots of the actual 3D cockpit where available. In Installed, click any preview to see it larger.
- When more than one file fits, the picker points out the first choice as a starting point. Aircraft names in the editor use the same symbols as the vehicle list.
- Cockpit photos retain more detail and support print, postcard, 35 mm film and anodized metal frames. Scratches and wear now affect the frame too.
- More aircraft have editable stock cockpits, including older bombers. Saving a cockpit photo with an existing exterior no longer fails on a false texture conflict.
- Studio checks for vehicle changes every second. The optional match pause reduces background work while you play; vehicle detection stays on.
- Large universal tank packs can install just the textures needed for the selected vehicle.
- Release notes show a date without a time and group small changes together.

## 4.1.0: 3D cockpit editor (2026-12-14)

- Use the real cockpit model to place a photo on a panel, then adjust its size, angle, color and opacity before saving. Create a stock cockpit template when you want to edit the texture separately.
- Choose Edit cockpit from an opened Browse post or an Installed skin. Or use Merge to pair a cockpit with an exterior for the same aircraft.
- Browse shows the selected skin in a side panel. Show only historical or anime skins, hide anime, or put historical skins first. More matches load as you scroll.
- Installed shows recently changed skins first. Merge has preview images and can separate self-made cockpit skins from downloaded ones.
- The new layout includes an aircraft preview, a welcome tour you can replay from Settings, release notes, and an option to open Explorer after saving or merging.
