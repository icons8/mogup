# Models

- [Dimensions, sources and GLB files](../model-lab/CATALOG.md)
- [The mogup-model skill](../.agents/skills/mogup-model/SKILL.md)

The library has 127 models: merch, drinks, bottles, office, packaging, print, screens and outdoor. The
description of each object names the source of its dimensions and what was assumed. The models are made for pictures. For
production, check dimensions, materials and tolerances against the original.

## Getting an object

- **From the library.** Choose a model when creating a case, or drag it into a frame. Materials, artwork and background can
  be changed without a connected model.
- **From the chat.** Describe a new shape with its dimensions, for example "Build a glass tumbler 124 mm high, 64 mm wide at
  the bottom and 94 mm at the top". A connected agent either finds a matching object or builds one from a real source:
  a product page, a drawing or a dieline it opened, or the dimensions you gave. It shows the source and the dimensions
  first. Without a source it builds nothing and asks for a link, a drawing or a front photo with a dimension. Numbers are
  checked locally, and the object is saved in the library of this browser profile. The chat can build vessels
  by profile, mug handles, flat sheets, boxes, folders, envelopes, stickers, brochures, books, notebooks and badges.
  Lids, flaps, covers, drawers and caps of these objects open with the same slider as in the library, and you can ask for
  the position at once: "Make a mailer box 220 × 160 × 70 mm, half open". Something else that opens is put together from
  up to 24 boxes and round parts, and up to four groups of them swing on an edge or slide: "Make a nightstand
  400 × 500 × 350 mm with a drawer above two doors". Each named group has its own slider, so "Open the drawer" leaves
  the doors closed. Closed, Partly open and Open move all of them.
- **From the repository.** For complex geometry use the skill above. The editor does not import PDF or DXF drawings as
  geometry. Other kinds of objects need a new builder or a prepared mesh.

## Rebuilding the library

Change the [parameters](../model-lab/products/README.md), then run from the root:

```sh
node model-lab/test.cjs
node model-lab/build.cjs
```

GLB files in metres, without logos, appear in `model-lab/models`. The Artwork material marks the printable area. The editor
uses the same [builder](../src/products.js) with the parameters from `assets/products.js`. Every object is scaled to fill its own
starting frame, so set relative sizes by hand when you combine objects.

Glass is a [Filament](https://google.github.io/filament/main/materials.html) material with a separate layer for print. The
inner wall and the bottom are real geometry. A glass cup or bottle with a wall and a base can hold liquid: its level, color
and dispersion belong to the object in the frame, not to the model. The editor and the Cycles renders refract through it,
caustics are not calculated. In GLB files glass is exported as alpha blending and the vessel is empty.

## Rules for the author of a model

Follow the [source analysis rules](../model-lab/AGENTS.md) and look through the [source base](../model-lab/sources.html) first.
Work on one product at a time. Keep the link, revision, sheet, units and the way each key dimension was obtained. Separate
dimensions from a drawing, measurements from a photo, calculated values and artistic decisions. Check the terms of use of
the source before you publish the model.

| What to show | Minimum source | What to check |
| --- | --- | --- |
| Website, phone screen, poster, ad surface | Image or vector file and proportions | Corners, legibility, no stretching. Scrolling for a website |
| Billboard with a support, city light frame, device body | Overall dimensions, front and profile, photos of the joints | Size of the opening, position of the support, glass, edges of the visible area |
| Bottle, tumbler, mug | Profile with a dimension, proof that the section is round | A second outline or diameter. Handle, lid and thread separately |
| Box, folder, folded print | Dieline, legend of cut and crease lines, thickness | Mark the print before folding. Order of folds, seams, open view |
| Clothes, tote bag | A photo with a dimension for a flat view. Patterns and more views for volume | Overall size, seams, distortion of the print, handles |

Pass numbers: base, parts, profile or faces, material, printable areas. If an independent dimension disagrees with the
source, write down the difference. Do not stretch axes separately to make it fit. Without a source or
dimensions from the person, do not build the model. If an outside agent is needed, show the user what will be sent. The
chat in the editor sends the connected agent the attached pictures and, for a new model, the first six pages of an attached
PDF as pictures.
