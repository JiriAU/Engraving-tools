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

The tool is a guide: the steps are listed on the left and the preview fills the right. Next and Back move through the steps, and any step can be opened directly by clicking it. Closed steps show a one-line summary of what was chosen there.

1. **Tumbler**: enter rim diameter, base diameter and height, or build the shape from sections (for example a straight body with a tapered base). Save shapes you reuse as presets.
2. **Design**: pick one of three modes. The step ends with the size to draw the artwork at.
   - **Logo**: a graphic at a given size and distance from the rim. Its shape is kept exact.
   - **Simple wrap**: artwork all the way round at true width. It cannot also meet itself, so it is cut at the back seam.
   - **Continuous wrap**: a pattern that joins seamlessly at the back. Shapes stay correct; their size follows the diameter.
3. **Template** (optional): save a blank file at the artwork size, with guides, to draw in.
4. **Artwork**: open an SVG, PNG or JPG. It is fitted to the artwork size from step 2. Convert text to outlines first.
5. **Rotary**: chuck or roller, and the tilt. The app shows the diameter to type into xTool Studio.
6. **Export**: save the distorted SVG or PNG. "At the laser" lists what to set on the machine and the size the file should have after importing; if the size differs, the import scale is wrong.

Without artwork the app shows a test grid. Engrave that first: it settles the rim direction and mirror setting for your machine, and its squares and circles show whether the correction is right.

The envelope frame, under "Distort it in Illustrator instead" in the last step, is the distorted outline for Illustrator's Object > Envelope Distort > Make with Top Object, for when you would rather distort there.

The 3D preview draws the tumbler with a wall a few millimetres thick. That is for looks only; the calculation uses the outside surface.

## Code layout

```
src/main, src/preload      Electron shell: window, file dialogs, presets file
src/renderer/src/core      calculations, no interface code
  geometry/                tumbler profile, machine model, the four mappings
  bezier/                  curve warping and the seam clipper
  svg/                     reading, flattening, warping and writing SVG
  raster/                  image warping and PNG resolution
src/renderer/src/tools     one folder per tool
  tapered-tumbler/steps/   one file per step of the guide; wizard.ts lists the steps
src/renderer/src/ui        shared controls and the step list (Stepper)
src/renderer/src/app       window layout and the tool list
tests/                     unit tests for everything under core
```

To add a tool, create a folder under `src/renderer/src/tools/` and add an entry to `src/renderer/src/app/toolRegistry.ts`.
