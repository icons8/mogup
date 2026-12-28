# Architecture

How Mogup is put together today, and what is planned. Read it before a large change; for running the tests see
[CONTRIBUTING.md](../CONTRIBUTING.md).

## The short version

Mogup is a web page in plain JavaScript with no build step. It draws with
[Google Filament](https://github.com/google/filament) 1.53.4 compiled to WebAssembly, on WebGL 2. A small Node.js server
serves the page on `127.0.0.1` and does what a page cannot: talks to models, runs Blender, fetches from Poly Haven. The
desktop app is the same page and the same server inside Electron.

```text
index.html ── classic scripts, one global scope, loaded in order
   │
   ├─ flow.js       cases, frames, versions, storage, undo
   ├─ studio.js     objects, poses, painting artwork onto label textures
   ├─ renderer.js   Filament: camera, materials, light, shadows, reflections
   ├─ export.js     PNG, JPG, ZIP of a series
   ├─ final.js      path-traced preview and export ──► server ──► pilot/cycles.mjs ──► Blender (pilot/cycles.py)
   ├─ agent*.js     chat, scene context, checked scene edits ──► server ──► Codex CLI, Claude Code, MiniMax CLI, your API
   └─ shoot.js      generated backgrounds and photos ──► server
server.mjs          local HTTP server
native/desktop      Electron shell, installers, signed updates
```

Opening `index.html` from disk also works. Without the server there are no connected models, no online search and no
path tracing.

## Where things live

In this table `.js` and `.css` files are in `src`, except `mcp-contract.js` in the root, and `.mjs` files are in `server`. `index.html` and
`server.mjs` are in the root.

| Files | Responsibility |
| --- | --- |
| `app.js`, `editing.js`, `settings.js`, `i18n.js` | Editor screens, inspector, canvas tools, settings, interface strings |
| `color-picker.js` | The color picker and the HEX field of every color input |
| `motion.js`, `motion.css` | Durations and curves, how menus, groups, panels and switches move between two redraws |
| `flow.js` | Cases, frames, versions, brand kits, saving to IndexedDB, undo and redo |
| `save-recovery.js`, `damaged-storage.mjs` | The warning that projects are not being saved, setting a damaged database aside in the desktop app |
| `exit-dialog.js`, `exit-question.mjs` | The question before the desktop app closes: the window in the page, and the system box when the page does not answer |
| `studio.js`, `ortho.js`, `surfaces.js`, `surface-decals.js`, `surface-wrap.js` | Objects in a frame, artwork layers, placing artwork on a face or around a shape |
| `products.js`, `assets/products.js`, `model-lab/` | Building the models from their dimensions, the built catalogue, sources and checks |
| `renderer.js`, `studio-finish.js` | The Filament renderer, light setups, the surface map |
| `material-library.js`, `catalog-finishes.js`, `cloth-finishes.js`, `packaging-finishes.js`, `print-finish.js`, `fine-paper.js` | Material and coating families |
| `hdri.js`, `hdri-filter.js`, `world-rim.js` | Light maps: built in, from Poly Haven, uploaded |
| `haven.js`, `haven.mjs` | Search and download of Poly Haven models |
| `brand-import.js`, `import-router.js`, `website.mjs` | Reading logos, PDF guides and websites into a brand kit |
| `pdf-brand.js` | Finding the logo, fonts and colors in the drawing of a PDF, without a model |
| `brand-kits.js` | The Brand kits page: the list and the board of one kit |
| `kit-apply.js` | A whole brand kit on the frames of a case, and the choice of the kit |
| `back-label.js`, `artwork.js`, `stickers.js` | Back labels, generated artwork, stickers on devices |
| `image-prompts.mjs` | What is added to a short request before it goes to an image model, per model family |
| `mcp-*.js`, `dot-*.mjs`, `dot-runtime/` | Letting a personal Dot see and edit the open frame, see [DOT-INTEGRATION.md](DOT-INTEGRATION.md) |
| `static-assets.mjs` | The list of files the server and the desktop package may ship |

A new script has to be added to `index.html` and to `server/static-assets.mjs`; `tests/node/server.test.mjs` checks that every script of the page
is served. The desktop package has no `src` and `server` folders: `native/desktop/build.mjs` puts their files into its top folder and
adjusts the links between them.

## Scene

A case holds frames. A frame holds objects with position, rotation and scale, a camera, light, background, overlays and
export proportions. Each object has a model id, materials per part and its artwork layers.

- Built-in models are parametric. Dimensions are data; a builder in `products.js` turns them into geometry. An object in
  a frame refers to the model and stores only what was changed. A saved version keeps its own copy of the frame.
- Artwork is painted into a label texture in the printable area of the model. A logo placed on a face or wrapped around
  a shape keeps an anchor in the object's own space, so it follows every pose.
- Text stays editable text.
- Every edit goes through the same undo stack, up to 60 steps per frame, whether it came from the mouse, the chat or Dot.

## Rendering

`renderer.js` keeps one Filament engine and one WebGL context for the canvas and the thumbnails.

**Camera and exposure.** Physical camera values f/16, 1/125 s, ISO 100. Motion renders at a lower resolution with 2× MSAA;
a still frame gets full resolution, 4× MSAA and ambient occlusion.

**Light.** A setup is a light map plus a key light, a reflector card and settings of the shadow. The setups are in the table
at the top of `renderer.js`; new frames use `white`. The light map can be replaced on its own and does not change the
visible background. Reflections use a cube map with 128-pixel faces.

**Shadows.** A Filament shadow map covers objects shading each other. The shadow on the background is a separate pass:
`assets/floor.mat` and `assets/receiver.mat` produce a mask with a wide cast part and a tight contact part, and the page
tints it by the colour of the background under it. In the neutral view the mask multiplies the background, takes 40 % at
its darkest point whatever the light is, and carries the colour of the object to the very edge; a white object gives a
slightly warm shadow and bare metal a neutral one. Still frames use larger masks than motion; the sizes are explained in
[qa/shadow-resolution](../qa/shadow-resolution/README.md).

**Reflections between objects.** The light version (`assets/neighbours.glsl`) approximates two nearest neighbours. The
detailed version captures the surroundings of up to four objects into cube maps of 128 pixels per face.

**Glass.** `assets/glass.mat` bends the image of what is already behind the object, so refraction is limited to what the
screen shows. Thickness, tint, index of refraction (1.51 by default), gloss and blur inside the wall are separate
settings. With several glass objects in line, the far ones can lose detail. Path tracing does not have this limit.

**Path tracing.** `final.js` sends the geometry, artwork and light of the frame to the server, which starts Blender 4.5 as
a separate process and returns a PNG. The differences between the two renderers are listed in
[pilot/README.md](../pilot/README.md).

Compiled materials are checked in. Changing a `.mat` file needs `matc` from the
[Filament 1.53.4 release](https://github.com/google/filament/releases/tag/v1.53.4).

## Background and export

The background is one of three things: a studio colour with or without a floor, a photo, or a generated image. It is a layer
under the objects, so changing it does not touch geometry, camera or artwork.

Export draws the same frame off screen at the chosen size, in overlapping tiles when it does not fit into one buffer. A
transparent PNG contains only the objects. Glass in it was rendered against the background of the frame and cannot refract
another background placed under it later. A series is exported one frame at a time and packed into a ZIP.

## Storage

Everything is in IndexedDB of the browser, under the address the page was opened from. A page at another port, a page opened
from disk and another browser profile each have their own storage. The desktop app has its own profile.

Saving is one transaction with a revision number. If another tab saved in between, the older tab is refused instead of
overwriting. The chat, attachments that were not sent and the undo history live in memory and end with the tab.

When saving fails, a window says so at once and offers to try again. The desktop app can also set the database aside, only
when it is damaged and only after the person agrees: the `IndexedDB` folder of the profile is renamed next to itself with
the date, nothing is deleted, and the open work is saved to a new database.

Chromium replaces some damaged databases with an empty one without a word: when `CURRENT`, the `MANIFEST` or a data file is
cut, zeroed or missing, or a record in the log is changed. So the desktop app looks at these files itself, after it has
taken its port and before it opens the page. It sets such a folder aside the same way and the page tells where it is. If the
folder cannot be renamed, Mogup says so and does not open. A cut log can leave whole files with projects that cannot be read
any more; then the page offers a new database.

## Models and agents

A model never writes to a frame directly. It returns a plan as JSON; `agent-context.js` and `agent-scene.js` check every
operation against the list of allowed ones and apply it to a copy of the frame. The result goes on the undo stack as one
step. The commands for light, materials, labels, stickers, brand, style, render, export and saving are in `scene-actions.js`:
one schema and one function each, used by the chat and by command-line agents. RT, the final render, export, saving and
discarding a frame run only when the person asked for them in the same message. The same goes for Dot, which has its own list in `mcp-contract.js` and needs permission for the open frame.

The server runs command-line agents in an empty temporary folder without a shell. Keys stay in the memory of the server
process and are not sent back to the page. What leaves the computer and when is in [SECURITY.md](../SECURITY.md); how to
connect a model is in [AGENT.md](AGENT.md).

Generated images come back as a background or as a photo version of the frame. The 3D scene stays as it was.

## Desktop app

`native/desktop` starts the local server and opens the page in Electron. The editor is a separate package from the shell, so
an update can replace the editor alone. An update is accepted only with a valid Ed25519 signature, the exact size and the
SHA-256 from the signed record. The process is described in [UPDATES.md](../UPDATES.md).

`native/tauri-metal` is a technical test of one mug drawn with Metal. It is not an application.

## Planned

No dates; an issue is the right place to discuss any of these.

- A project folder that can be copied to another computer, instead of storage tied to one browser profile.
- Model packs that can be downloaded separately from the editor.
- Generation jobs that survive a restart of the app.
- Checks of path tracing on more graphics cards under Windows and Linux.
