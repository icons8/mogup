# Path tracing in Mogup

Mogup draws the editor with Filament and uses Cycles, the renderer of Blender 4.5, for path-traced preview and export.
This folder holds the Cycles side and the experiments it grew from. The `.js` files in the diagram are in `src`.

```text
flow.js → the current frame → studio.js → camera, objects, artwork
                                ├─ renderer.js → Filament → canvas, export.js → PNG
                                └─ final.js → /render/final → cycles.mjs → cycles.py → PNG
```

| File | What it does |
| --- | --- |
| `cycles.mjs` | Starts and stops Blender, passes the frame, reports progress |
| `cycles.py` | Builds the Blender scene from the frame and renders it |
| `cycles_device.py`, `windows-cycles.mjs` | Choice of the graphics card, Blender download on Windows |
| `compile.py` | Compiles the Filament materials, needs `matc` 1.53.4 in PATH |
| `start.mjs`, `pilot.command` | A separate test window with its own profile |
| `lab.js`, `orbit.js`, `three-test.js`, `smoke.py` | Test scenes and measurements |
| `finish-lab`, `cloth`, `cloth-weaves`, `material-swatches`, `coverage`, `rib-band`, `surface-lab`, `world-lab` | Materials and light, each with its own notes and tests |

## In the editor

- Two buttons under the camera axes turn path tracing on: **Fast Render** with 8 samples and **Render HQ** with 32. The first
  noisy picture has 1 sample at half size, then 4 and 16 at full size, and only the last pass is denoised. The normal 3D view
  stays on the canvas until the first picture is ready and follows the pointer while the camera moves. When the camera stops,
  Cycles starts again from one sample in the same Blender, which stays open for two minutes after the last picture. An edit of
  the scene starts a new one. Press the active button again to go back to the normal view.
- **Ray tracing** in the export dialog renders the file with 32 samples at the size of the frame or larger, up to 4096 pixels
  per side. It works for PNG, transparent PNG, JPG and a ZIP of several frames. A large frame is rendered in parts, so that
  it fits into memory.
- The separate final render window offers 8, 32 or 128 samples, up to 4096 pixels per side.
- **Settings → Rendering → Ray tracing on the canvas** turns the same live view on and off.

Noise is removed with OpenImageDenoise. A new render cancels the previous one, and closing the window stops Blender. If path
tracing is not available, the editor says why and normal export keeps working.

Blender is found in its usual folder, or at the path in `MOGUP_BLENDER`. On Windows x64 Mogup can download it on first use.

## How the two renderers differ

| | Filament | Cycles |
| --- | --- | --- |
| Composition | Camera matrix, vertical field of view, object poses | The same matrices, triangles, normals, UVs, artwork and materials |
| Surface maps | Linear 1024 × 512 atlas: RG normal, B height, A mask | The same bytes, used as normal and bump |
| Glass | Refracts what is already on the screen. Up to a few objects in line | Refracts the real shape with an inner wall and absorption. Blur and roughness become one value |
| Light | Light map, key light, reflector card | The same light map as a panorama, the key light and cards as objects |
| Edges | Reflections outside the frame are partly missing | 10 bounces, no complex caustics; light through glass shadows is approximate |
| Colour | Filament tone mapping | Khronos PBR Neutral |

Expect small differences in the brightness of glass, in refraction with several transparent objects and in very fine
textures after denoising. Some materials have a simplified Cycles version, and the editor warns about it before rendering.

## The test window

`pilot/pilot.command` runs on a Mac with Apple silicon. It gets Electron 45.8.2 if it is not there yet, keeps everything in
`dist/pilot` and opens the editor at `127.0.0.1:43861` with its own profile and updates turned off. Do not move your real
projects into that profile.

```sh
node --test --test-concurrency=1 pilot/*.test.mjs
MOGUP_TEST=1 pilot/pilot.command --remote-debugging-port=19386
python3 pilot/smoke.py --gpu     # in another terminal; without --gpu the slow render is skipped
```

`smoke.py` needs Python Playwright. The path tracer was developed on an Apple M5 with Metal. Other graphics cards are tested
less, so reports from Windows and Linux are welcome.

## Why Filament and Cycles

Three.js with a path tracer in WebGL and a native Metal renderer were considered as well. Three.js would have needed the
artwork, materials and glass to be moved over again without a visible gain in quality. A native renderer would have to be
written and supported separately for each system. Filament runs the same way in the browser and in the desktop app, and Cycles is
a mature path tracer that runs as a separate program.
