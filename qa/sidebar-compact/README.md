# Compact inspector (cumulative candidate)

Run from this checkout, with Node.js, Python Playwright and a Chromium binary:
`MOGUP_TEST_CHROMIUM="/path/to/chromium" python3 qa/sidebar-compact/editor.py --out /tmp/mogup-sidebar-qa`.
Uses shipping index.html and Filament on loopback (headless Chromium SwiftShader), isolated temporary browser storage; it doesn't touch production, user scenes, accounts, or update metadata.

Material recipe/action IDs, original scene IDs and saved lighting schema are unchanged. Common body finishes are matte, satin, gloss, metal. If metal is ineligible, use a compatible fourth when present; never offer an unusable quick action to fill a slot. All eligible and ineligible named products are still visible under More. Previously saved custom types remain in Saved. Font defaults are explicitly written on **new** user text and supplied samples; existing implicit Arial and explicitly chosen fonts stay unchanged. The bundled Mogup logotype remains its existing artwork.

## Asset provenance check (private review, not legal clearance)

No material or light source from a third-party reference was imported, renamed, redistributed, or re-baked in this change. Geometry, textures, shader binaries, lights and recipes are untouched. The only generated catalogue edit is the human-readable name taken from cardUS's measured 88.9 × 50.8 mm dimensions. Its registry ID/aliases/mesh did not change.

Reviewed the inventories (read-only): THIRD-PARTY-NOTICES.md blob `076c23b9b25a8785e0d13beed3fc9e8ef99d5720` and NOTICE blob `181f0507b5576b3d4c27f7ad41cfe8e453734eff`. The inventory identifies licensed Filament, Inter/OFL and generated Mogup swatches. Checked the Inter license in assets/LICENSES.txt. The notices were not edited.

* Manufactured finishes: commit `4954cf89fab001598f188442f2fc0feb1b2ee5c2` adds assets/catalog-surface.glsl, the recipe source, build_catalog.py and native material tests together. pilot/finish-lab/CATALOG.md identifies an authored procedural family and no outside textures.
* Textiles and paper: pilot/cloth-weaves/README.md documents original woven patterns; qa/fine-paper/build.py and README supply seeded generated fields and height digest. qa/polymer/README.md documents the clean source for its scoped polymer. pilot/material-swatches/README.md and fabric-proof-sources.json identify Mogup-generated preview input and baking.
* This is a source/inventory review. Generated previews and a Filament license do not establish rights in arbitrary upstream artwork or every shader. The privately gifted reference's redistribution grant was not inspected or established. No evidence of a byte-for-byte borrowed implementation was identified in these paths; no claim of a forensic equivalence audit. Do not publish a recovered vendor bundle or an unattributed texture on the strength of this note.
