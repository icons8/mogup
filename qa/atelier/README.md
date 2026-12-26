# Product studio light

**Light → Product studio** is a light setup for the normal view. New frames use [White studio](../white-studio/README.md).

It separates three jobs. A large source on the ceiling lights the top, a wide source on the left and a narrow one on the right
draw the shape in reflections, and the dark part of the surroundings keeps the edge readable. The reflector card is at 35%, which
helps gloss without turning it into a mirror. Colours and exposure are not adjusted.

- Key light 60000, light map 33200 in the units of the engine, direction [.57, -1, -.48], softness 79, coloured bounce 30, card
  width 48.
- The light map is neutral and baked in advance: 128 pixels, six faces, four roughness levels and three bands of diffuse
  harmonics. The file is about 689 KiB.
- Ambient occlusion is weaker than in other setups, radius .10 and intensity .52, because the contact shadow is a separate pass.

The setup changes neither materials, logos nor geometry. Saved frames keep the setup and the light map they were made with. The
light map goes to the path tracer too.

## Known limits

- The effect was compared on 13 objects and materials with three setups: glazed ceramic, metal, a box, fabric, ribs, clear and satin
  glass. The captures were made with a software renderer, so they say nothing about speed on a real graphics card.
- Light does not create a weave: a smooth fabric on a simple mesh still looks too even.
- The view and the path tracer use different tone mapping. When they disagree, check that first and do not correct the material
  colour for it.

## Tests

Needs Python 3.10 or newer, Playwright, Pillow and Electron with WebGL 2. The app itself does not need the bake.

```sh
node qa/atelier/bake.mjs
node --test qa/atelier/check.mjs pilot/render-contract.test.mjs
python qa/atelier/capture.py --out /tmp/atelier-test --electron /path/to/electron
python qa/atelier/capture.py --acceptance --looks atelier --out /tmp/atelier-ui --electron /path/to/electron
python qa/atelier/board.py /tmp/atelier-test /tmp/atelier-report
```

To capture six control frames of another version, add `--root /path/to/release-tree --quick --looks studio white`.

## Reading

The [Filament documentation](https://google.github.io/filament/main/filament.html) explains image-based light and how roughness
levels are prepared; the [materials guide](https://google.github.io/filament/main/materials.html) explains base colour, roughness
and normals.
