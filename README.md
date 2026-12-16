# Engraving Tools

A desktop app with helper tools for laser engraving. The first tool corrects artwork for tapered tumblers on a rotary.

## Run it

Needs Node 22.12 or newer (built and tested on Node 26).

```
npm install
npm run dev        start the app with live reload
npm test           run the unit tests
npm run typecheck  check types
npm run smoke      build, start the app and check it end to end
npm run dist       build the installer and portable exe into dist/
```

If `npm run dev` reports "Electron uninstall", the Electron runtime was not downloaded during install. Run `node node_modules/electron/install.js` once.

## Tapered tumbler tool

A rotary turns a canvas distance into rotation using one fixed diameter. On a tapered tumbler the real diameter changes along the length, so uncorrected artwork comes out narrower toward the small end. The tool pre-distorts the artwork so it engraves true.

1. **Tumbler**: enter rim diameter, base diameter and height, or build the shape from sections (for example a straight body with a tapered base). Save shapes you reuse as presets.
2. **Design**: pick one of three modes.
   - **Logo**: a graphic at a given size and distance from the rim. Its shape is kept exact.
   - **Simple wrap**: artwork all the way round at true width. It cannot also meet itself, so it is cut at the back seam.
   - **Continuous wrap**: a pattern that joins seamlessly at the back. Shapes stay correct; their size follows the diameter.
3. **Rotary**: chuck or roller, and the tilt. The app shows the diameter to type into xTool Studio.
4. **Artwork**: open an SVG, PNG or JPG. It is fitted to the artwork rectangle shown under Results. Convert text to outlines first.
5. **Export**: save the distorted SVG or PNG. After importing it into the laser software, check that its size matches "Laser file size".

Without artwork the app shows a test grid. Engrave that first: it settles the rim direction and mirror setting for your machine, and its squares and circles show whether the correction is right.

The design template is a blank file at the artwork size with guides. The envelope frame is the distorted outline for Illustrator's Object > Envelope Distort > Make with Top Object, for when you would rather distort there.

## Code layout

```
src/main, src/preload      Electron shell: window, file dialogs, presets file
src/renderer/src/core      calculations, no interface code
  geometry/                tumbler profile, machine model, the four mappings
  bezier/                  curve warping and the seam clipper
  svg/                     reading, flattening, warping and writing SVG
  raster/                  image warping and PNG resolution
src/renderer/src/tools     one folder per tool
src/renderer/src/app       window layout and the tool list
tests/                     unit tests for everything under core
```

To add a tool, create a folder under `src/renderer/src/tools/` and add an entry to `src/renderer/src/app/toolRegistry.ts`.
