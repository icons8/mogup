# Fabrics

Woven, knitted and pile fabrics for the two tote bags of the library, cotton and canvas. Select the body, open Material and
choose a fabric. "None" returns the original material. The colour of the body, the colour of the handles, the artwork and
old scenes do not change.

| Fabric | What is modelled | Size at 100% |
| --- | --- | --- |
| Cotton jersey | A loop with two legs and a sunken crown, a faint fuzzy reflection | 13 columns and 16 rows per 8 mm, about 0.62 × 0.50 mm per loop |
| Plain linen | Warp and weft 1:1, alternating overlap, uneven thread | 15 × 14 threads per 8 mm, about 0.53 × 0.57 mm |
| Warp satin | Five-thread 4/1 with a shift of 2, a directional highlight without a metal look | 30 × 25 per 8 mm, about 0.27 × 0.32 mm |
| Velour | Short bending fibres with a common direction, brighter against the pile | Fibre length 0.61 mm, width 40 µm |
| Wool felt | Curled fibres pressed flat in random directions, a soft diffuse look | Fibre length 0.78 mm, width 47 µm |

These sizes are starting values chosen for Mogup, not measurements of a particular cloth. Pile length means the length in the
surface pattern, not the height of the silhouette: felt and velour have no separate hairs. Long plush and meshes with open
holes need a different method.

## How it works

- A generator makes a repeating 512 × 512 tile for 8 × 8 mm. RG is the normal, B the local roughness, A a weak neutral
  variation of gloss. Tiles depend only on their settings and are cached.
- UV0 stays with the artwork. UV1 holds the flat pattern of the bag in millimetres, so the weave does not follow the scale
  or the rotation of the object. Adjacent pieces of one panel share the phase, the bottom and the side have their own seams.
  Handles, edging and stitches are separate.
- Thread fabrics and pile use the Filament cloth model. Satin uses the lit model with anisotropy and sheen.
- The base colour is exactly the colour of the material or of the printed image. The fabric changes only the normal, the
  roughness and the reflection of fibres.
- Changing scale, tilt, colour or light does not rebuild a tile. Changing length, density or bend can rebuild one.
- An object without a UV1 map in millimetres does not get fabrics.

The normal view and normal export show the weave. Path tracing keeps the shape, colour and artwork but not the weave, and the
editor says so before rendering.

## Tests

From the root of the repository:

```sh
node --test pilot/cloth/*.test.cjs pilot/finish-lab/angular.test.mjs
MATC=/path/to/matc-1.53.4 python pilot/cloth/compile.py
MOGUP_ELECTRON=/path/to/electron python pilot/cloth/proof.py /tmp/mogup-textile
MOGUP_ELECTRON=/path/to/electron python pilot/cloth/ui.py /tmp/mogup-textile
MOGUP_ELECTRON=/path/to/electron python pilot/cloth/production-export.py /tmp/cloth-proof
python pilot/cloth/boards.py /tmp/mogup-textile
```

The captures use a local server, a temporary profile, Python Playwright and Pillow, without outside requests. The compiler can
change a service UUID in the compiled material when you rebuild it.

## Sources

[Filament Materials](https://google.github.io/filament/Materials.html) for the cloth model, sheen and anisotropy;
[CottonWorks, Knit Basics](https://cottonworks.com/learning-hub/knitting/knit-basics/) for the legs and crown of a loop;
[CottonWorks, Basic Woven Fabric Designs](https://cottonworks.com/learning-hub/weaving/basic-woven-fabric-designs/) for plain
weave and satin.
