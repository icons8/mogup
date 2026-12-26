# Position of the ribs

Material → Texture and varnish → Ribs.

- **Band** covers a part of the wall. "Move: lower / higher" shifts it, "Band height" sets how much of the part it covers.
- **Whole part** covers the outer wall from edge to edge. Switching back to Band restores its previous settings.
- **Rib depth** and **Rib scale** are independent. At 50% the ribs are half as wide as usual, at 333% about three times as wide.

The lid, tab and bottom of a can use other surfaces. The grain of a metal coating does not change with the ribs.

Saved scenes without these fields keep the previous range, [0.5, 0.958], and are not migrated. The settings change only the row
mask of the relief in the shared surface map. UVs, artwork, colour and geometry stay the same.

## Tests

1. `node --test pilot/rib-band/band.test.cjs` compares every byte of the previous atlas and the edges of the mask.
2. `MOGUP_CHROMIUM=/path/to/chromium python pilot/rib-band/check.py /tmp/rib-proof` needs Python Playwright and Pillow. It saves
   `lower.png`, `higher.png` and `whole.png`: the real Filament canvas with one can and one camera. A repeated frame may differ
   by up to 0.45/255 per channel on average because of dithering; scene parameters and the atlas have to match exactly.
3. `MOGUP_CHROMIUM=/path/to/chromium python pilot/rib-band/scale-ui.py /tmp/rib-scale-proof` checks the scale.

None of them needs an outside network.
