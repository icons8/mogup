# Dry, fine-fibre paper

Fine fibre is offered on every model whose material is paper or board (`finePaperEligible` in src/fine-paper.js), so a new model gets it from its description. Pouches of film, plastic badges, signs, cloth, glass and metal do not take it. New print and office stationery starts on it, packaging and cups only offer it. Saved objects have no paperFinishId and keep their look, and a finish somebody picked is never replaced.

`paperChart` unfolds the whole model like a dieline: triangles turn around their shared edges, so fibres run on across folds, corners and walls and keep their true size. The chart parts only where the paper cannot be laid flat. A size given by hand multiplies the chart (`fineSpan`), so the object grows and its fibres do not. `chart.test.mjs` measures this on every paper model.

## First version, 0.2.44: three stocks

Baseline: Mogup 0.2.43, e494f14614299d0c0042c6ac7f2c324ec34d35b3, tree 8e7686000395e0d4f557a03c434654e2954ee2d6. No printing or saved-scene migration. In Materials → Paper choose "Fine fibre · uncoated paper" on noteWire notebook, boxTuck folding carton or card90 cards. Other products, papers, and the default retain their existing finish. The 20 µm is the height ceiling, not the width of a fibre.

A deterministic 512×512 field tiles at 12 mm. Original seed 101; 11,000 rounded, oriented fibre capsules with lengths 0.20–0.52 mm and widths 0.042–0.088 mm. Height is uint16, peak-to-valley ceiling 0.020 mm; roughness = 0.88 + 0.055 × (height − 0.5). No random tint added to art. Generate again using Python/NumPy and Google Filament 1.53.4 matc: `python qa/fine-paper/build.py /path/to/matc`. The exact required little-endian height SHA-256 is 737915d62e822c133d731c50eae13bdea530ed744bd8c69d10e0d096811d75cb.

Ordinary editor uses Filament shader-derived normals: UV1 metric chart, height high/low RG, signed 8-bit central gradients BA. Cycles reads the same shared uint16 height, same chart, and uses physical Bump distance. These implement the same underlying material, not identical gradients or color rendering. Existing UV0, print pigment and shape preserved. The chart belongs to the rest shape, a bent sheet keeps it. No support for fabrics, adjustable physical pattern size, or arbitrary mesh stock.

A 512² RGBA8 texture with full mip chain costs 349,525 texels (~1.33 MiB), lazily allocated once and reserved from promotion budget thereafter. Existing minimum resolution is still honoured. Mesh cache and auxiliary UV are extra geometry overhead, not part of this texture count. Static data+program JS itself is ~1.5 MB before compression, loaded with the editor. No existing program binary was replaced. A frame sends the shared height to Cycles once, never once per object.

## Reproduce

- `node --test qa/fine-paper/contract.test.mjs qa/fine-paper/chart.test.mjs qa/shadow-resolution/policy.test.mjs` checks stock eligibility and constrained texture budget.
- With Python 3, Pillow, Playwright, Chromium, and Node: `PROOF=/tmp/fine-proof CHROME=/path/to/chromium python qa/fine-paper/capture.py`. Linux/SwiftShader path; real studio server/new browser context. Source notebook+two cards+pen fixture is in this directory. For native run use the same evaluations in an isolated Electron context with hardware acceleration. The real Mac QA used the project's generic Electron binary, not the installed application or the user's profile. For raking light, additionally set scene keyHeight=12 before drawing.
- `python qa/fine-paper/verify.py /tmp/fine-proof` compares 3 products × 2 camera distances, per-triangle metric, geometry, normals, artwork UV0, original label bytes, lighting, unrelated meshes/materials and ×3 art.
- Each capture directory has a real final-scene shot.json. Render it with `blender -b -t 3 --factory-startup -P pilot/cycles.py -- /tmp/fine-proof/boxTuck-F-close`. Native Metal proof used 720×540, 64 spp, denoised, six A/B close renders. Cloud CPU also rendered all 12 at 480×360, 12 spp. Neither is a glass/RT/shadow release gate.
- .43 A vs candidate-off Mac: all six Cycles payloads identical; independent Filament runs differ by at most 2/255 per RGB channel. Native indexedDB save/reload preserves the selected ID, original artwork, logo and tint. With Fine on, all 3,064 checked material triangles retain UV0/normals/geometry exactly; maximum relative error of material step in final sampled poses is below 0.03%.
- Independent visual review: on box and cards close up the dry grain reads and edges remain crisp. Whole scene intentionally subtle; the notebook under its ordinary light does not change dramatically. Cycles denoising softens the finest fibre response relative to the ordinary editor. No claim of complete picture parity or of a new paper default.

The local 144 px catalogue swatch is baked from the actual Fine20 card90 on M5 Filament in the packaged editor. It shows the card at zoom 0.9 and a 53 × 53 px inset at 1:1 from zoom 3.2, with the same scene and material. It does not load a generator or change any scene colors when selected.
