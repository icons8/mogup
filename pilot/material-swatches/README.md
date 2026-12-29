# Material samples

The pictures in the material library are real Filament frames, baked in advance on one calibration shape with the same light and
the same camera. They show the reference colour of a material, not the current colour of the object. Choosing a sample changes the
coating; colour and artwork stay with the object. The glass sample has a flat strip behind it so that refraction is visible.

The files are 144 × 144, loaded when needed and cached. Showing them takes no WebGL and no outside requests.

```sh
MOGUP_ELECTRON=/path/to/electron python3 pilot/material-swatches/bake.py /tmp/mogup-swatches
MOGUP_CHROMIUM=/path/to/chromium python pilot/material-swatches/bake-catalog.py assets [id ...]
```

`bake-catalog.py` renders paper, catalog finishes, resin, fabric and the polymer. Name the ids to bake only those. It renders on
SwiftShader; set `MOGUP_ANGLE=d3d11` (or `metal`, `gl`) to use the graphics card, which is much faster.

Bake the samples again after changing the light, the calibration shape or a coating, and compare them at 48 and 64 CSS pixels. When
you replace the files, change the version in their URL in src/material-library.js, server/static-assets.mjs, bake.py, bake-catalog.py,
tests/node/server.test.mjs, qa/fine-paper/contract.test.mjs and pilot/coverage.

## Adding a family

Add a category only together with a working recipe, a check of where it can be applied and its own picture.

- Paper and fabric: a bent plate with a visible edge, the same scale of light, a neutral scene.
- Pile: turn the light instead of drawing fibres.
- Glass and resin: a target behind the sample.
- Luminous surfaces: a neutral shelf that shows the reflected light.
- Silver, iridescent coatings, paper and glass keep their own colour. Do not tint them to match the interface.

## Library and saved materials

The library reads its parameters from the finishes Mogup already has. A picture alone does not switch a material on: for fabrics
this is decided by `textileReadyIds`.

**Preview** shows a coating on a copy of the current frame without changing the scene. **Apply** makes one change that can be undone.
**Save** keeps the parameters of the coating under a name in this browser profile. The colour, maps, wall thickness, artwork,
UVs and position are not saved. A saved material that does not suit the selected part stays visible but inactive.

## Tests

```sh
MOGUP_CHROMIUM=/path/to/chromium python pilot/material-swatches/catalog-ui.py /tmp/mogup-catalog-proof
node --test pilot/material-swatches/catalog.test.cjs tests/node/server.test.mjs pilot/finish-lab/catalog.test.mjs pilot/finish-lab/composed-finishes.test.cjs pilot/cloth/textile.test.cjs
```
