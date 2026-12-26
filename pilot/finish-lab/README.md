# Independent opaque finishes

Enamel and Soft vinyl are optional body presets for compatible opaque ceramic, metal, can and badge models. They do not replace the product's colour, artwork, trim, or stored legacy gloss. Selecting an existing finish, glass, or material reset clears the preset. Other materials keep their old path.

The three percentages independently control base roughness, clearcoat weight and clearcoat roughness. The final worker receives the same three values on its Principled BSDF. The preview's fine grain is a studio approximation, not a claim of pixel equivalence with Cycles.

**Rebuild.** From the repository root, with Filament SDK 1.53.4 on PATH, run `python3 pilot/finish-lab/rebuild_opaque.py`. It rewrites **only** slots 1 (ordinary lit) and 4 (traced lit) of `assets/filament-data.js`. `print-reflections.glsl` is the original opaque trace used in the shipped program, deliberately separate from the later glass-transmission helper; rebuilding with the glass helper changes legacy slot 4. No glass, subsurface, WASM, or IBL replacement is required. Filament creates an 8-byte per-build MAT_UUID: compare all other binary contents when checking reproducibility.

**Tests** (in a disposable local profile):
- `node --test pilot/finish-lab/recipes.test.mjs`
- `python3 pilot/finish-lab/ui_test.py /tmp/mogup-shell-test /absolute/path/to/electron` checks the actual production server, camera captures, controls, brand paint, final export and IndexedDB after stopping and reopening the isolated Electron process with the same temporary profile.
- `blender -b --factory-startup -t 1 --python-exit-code 11 --python pilot/finish-lab/check_cycles_input.py -- /tmp/mogup-shell-test` checks actual exported values in Blender's material graph; it is not an image-difference test for the two renderers.
