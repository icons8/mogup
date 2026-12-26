# Mogup model lab

The 3D models of the Mogup library are built here from numeric parameters. No server, keys or network are needed.

- `products/*.json`: one file per item, all sizes in millimetres. The format is described in [products/README.md](products/README.md).
- [`build.cjs`](build.cjs): checks the parameters and writes `models/*.glb` and `../assets/products.js`.
- [`test.cjs`](test.cjs): checks the geometry: sizes, closed meshes, print areas and UVs.
- [CATALOG.md](CATALOG.md): every item with its known sizes, its source and what was estimated.
- [sources.html](sources.html): public size sheets and drawings that are useful as references.
- [AGENTS.md](AGENTS.md): how to choose a source for a new model.

## Rebuild the library

```sh
node model-lab/test.cjs
node model-lab/build.cjs
```

The GLB files are in metres, stand on Y=0 and face +Z. The `Artwork` material marks the print area. The editor builds the same meshes from the parameters in `assets/products.js`, so rebuild after every change in `products/`.

## Limits

The models are made for pictures, not for production. Inner walls, bases and small details are simplified. Check sizes, materials and tolerances against the original before printing.
