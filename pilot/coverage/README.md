# Material coverage

`registry.json` lists 33 materials, 28 in the library and 5 additional ones, and the Mogup finish behind each of them. A test
checks that every entry leads to a working finish. The colour and the logo come from the object, not from the sample.

The All tab shows the whole library, even the coatings that do not suit the selected part. Those are marked "Other part": a
fabric needs a mesh with real dimensions in UV1, a paper finish needs a printed surface.

- Resin is a glossy resin varnish, not scattering inside the volume.
- Translucent polymer works on two solid keyrings. Light passes into the material; it does not glow. See
  [qa/polymer](../../qa/polymer/README.md).
- Directional velour, plush and soft wool use their own pile maps and five transparent shell layers. There is no separate mesh
  for each hair and no cloth simulation.
- Stretch means the look of an interlock knit. The model does not stretch.

Fine weaves look alike from a distance and differ in close-ups. All of this is the normal view; path tracing can look
different.

## Tests

No outside network is needed.

```sh
node --test pilot/coverage/*.test.cjs pilot/material-swatches/*.test.cjs pilot/cloth/*.test.cjs
MOGUP_CHROMIUM=/path/to/chromium python pilot/coverage/bake.py /tmp/material-receipt
MOGUP_CHROMIUM=/path/to/chromium python pilot/coverage/paper-proof.py /tmp/paper-receipt
MOGUP_CHROMIUM=/path/to/chromium python pilot/material-swatches/catalog-ui.py /tmp/material-ui
```
