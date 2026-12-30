# Mogup user guide

What the editor can do and where to find it. For a quick look at the project start with [README.md](README.md).

- [Run the editor](#run-the-editor)
- [From a brand to a series](#from-a-brand-to-a-series)
- [Working on the canvas](#working-on-the-canvas)
- [Artwork and packaging](#artwork-and-packaging)
- [Library](#library)
- [Light and shadow](#light-and-shadow)
- [Glass and reflections](#glass-and-reflections)
- [Screens and pages](#screens-and-pages)
- [Generated photos and backgrounds](#generated-photos-and-backgrounds)
- [Chat](#chat)
- [Ray tracing](#ray-tracing)
- [Versions and export](#versions-and-export)
- [Where your work is stored](#where-your-work-is-stored)

## Run the editor

The simplest way is the desktop app: [README.md](README.md#install) has the installers and what to press at the first launch.

To run the editor from source you need desktop Chrome with WebGL 2 and Node.js 24. There is nothing to build and no npm packages to install.

```sh
git clone https://github.com/icons8/mogup.git
cd mogup
node server.mjs           # the editor on http://127.0.0.1:49172
node server.mjs --codex   # the same, with your ChatGPT subscription through the Codex CLI
```

On a Mac you can open [mogup.command](mogup.command) instead of the last command. `index.html` opened straight from disk
works too: you get the library, manual editing and export, but no connected models and no online search.

The desktop app in [native/desktop](native/desktop) is the same editor in Electron. It keeps its projects apart from Chrome.
[UPDATES.md](UPDATES.md) describes how it is built and updated.

## From a brand to a series

1. Click a preview on the home screen to open that mockup at once. For a series with one look press **New case**.
2. Give the case a name and upload a logo: SVG, PNG, JPG or WebP, up to 12 MB. An SVG or a PNG with a transparent background works best.
   You can also start without a logo. Pick colors from the palette under the image, click a point of the image, or take
   them from another picture with **Pick from image**.
3. Mark the objects and compositions you need. Their previews show your logo and colors. One mockup opens in the editor,
   several open as a board. **Grid** and **Portfolio** are next to it. A case with none of its frames on the board opens in
   **Grid**.
4. **New frame** adds another mockup with the same brand. To try a variant of one frame, duplicate it in **Grid**.
5. **Export** saves what is open: the board as one picture from **Board**, the whole series from **Grid**.

**Brand kits** keep logos, colors and other material for later cases. A kit can be filled from a PDF: Mogup asks the connected
ChatGPT model to find the logos and colors in it. Leave the app open while it reads the file; you can go on working.

A change in the brand kit updates the shared logo in the working frames. Pictures you replaced by hand and saved versions stay
as they are.

The search at the top (⌘K on a Mac, Ctrl+K on Windows and Linux) finds cases by name, and mockups by name and by the objects
in them.

## Working on the canvas

- **Add.** Drag an object from the library to its place, or click it to have it placed for you.
- **Move, rotate, scale.** Select an object and pull an arrow or a ring: they follow the object's own axes and turn with it.
  **Reset rotation** in the corner of the frame turns the object back as it was. Keys: G moves, R rotates, S scales.
  A moving object snaps to zero and to its neighbors; hold Alt (Option) to turn snapping off. An object turns in steps
  of 10°, with Shift in steps of 15° and with Alt by whole degrees. Shift while moving changes depth.
- **Camera.** Drag the compass or an empty place, or hold Alt (Option) and drag anywhere. Space and drag shifts the frame,
  the wheel zooms. A click on the end of a compass axis shows that side. The camera menu holds the projection,
  the lens and saved views. In the orthographic projection parallel edges stay parallel, and there is no lens to set.
- **Material.** Select a part of the object, then choose a sample or set gloss and metal by hand.
- **Background.** The **Frame** tab has the color, your own photo, **Transparent background**, **On floor** and **Floating**.
  **Background blur** keeps the object sharp.
- **Overlays.** The **Effects** tab adds leaf shadow, glare, a beam, blinds or your own picture over the frame. Drag it on the
  canvas, set its strength and size.
- **In frame.** The list on the left selects and hides objects. Hidden objects are not exported.

Handles and highlights never get into the export. Undo keeps up to 60 steps per frame.

## Artwork and packaging

Drop an SVG, a picture or a PDF on an object and choose where it goes: onto the surface or into the brand kit. You can also
paste from the clipboard. On phones, tablets and laptops the screen and a sticker on the body are edited separately. From a
PDF take one page as artwork, or have the whole document sorted into a brand kit.

Drag the middle of the artwork to move it, the circle to rotate it, the corners to scale it. The lock keeps proportions. Artwork may
be larger than the object. **Replace** swaps the picture and keeps its size, position and angle. Text is edited right on
the canvas, under the frame of the selected line. A plain background of an uploaded picture can be removed in the settings of
the artwork, and brought back.

To change the font, select the text and press the font name under the frame or in the panel on the right: search Google Fonts
and the fonts installed on your computer, then pick a style in the panel. If a project uses a font this computer does not
have, the text is shown in Arial, a note says so, and the project keeps the name of the font.

**Wrap around sides** and **Wrap over top** carry one picture over several faces. They work on flat paper, straight boxes and
cylindrical walls.

The editor can also draw simple abstract, minimal and line patterns without any model. With ChatGPT connected, describe
the picture you want.

**Back label** lays out the back of a pack in an area you mark: choose the country, name the product, set the weight
or volume. The barcode moves separately from the text. On dark packs and glass a backing appears under the label. The ingredients,
nutrition facts and barcode are there for the look only. Replace them with checked data before printing.

## Library

127 models: packaging, bottles, mugs, stationery, cards, badges, bags, devices and outdoor advertising.
[The catalog](model-lab/CATALOG.md) lists their sizes and sources.

- **Laptops** follow the sizes published by their makers. **Lid angle** goes from 0° to 135°, at 90° the screen
  is upright. In the chat: "Open the lid to 115 degrees".
- **Vials** come in clear glass, frosted glass and ribbed plastic, 50 ml.
- **Your own object.** Describe it in the chat: the shape, the material and at least one known size.
  [docs/MODELS.md](docs/MODELS.md) explains what this can and cannot do.
- **Search Poly Haven** looks through the free [Poly Haven](https://polyhaven.com) models, all CC0, and downloads a GLB with 1K
  textures. It needs the local server and the network. The file is saved for use elsewhere: it is not added to the frame.

## Light and shadow

Open **Light** above the canvas or in the right panel. **Product studio** is the light of a new frame; a mockup from
the library keeps the light of its card. **White studio** is brighter and softer, **Soft studio** gives a wide side highlight, **Contour** narrow reflections with a dark edge on metal and gloss, **Window** daylight with a longer
shadow, **Horizon** suits packs in the air. Choosing a setup resets manual light settings; the background, camera and artwork
stay.

- **Tint shadows to background** takes the color of the shadow from what lies under it. Turn it off for a denser shadow.
- **Shadow sharpness** sets the edge. **Shadow fade** makes the shadow lighter away from the object; at 0 it is even.
- **Reset light** goes back to **Product studio**.
- On the canvas, the light handle sets the strength and direction of the lamp together with its shadow. The HDRI handle
  turns the reflections when dragged sideways and strengthens them when dragged up.

An HDRI lights the frame instead of the preset: the lamp goes out, and the button under the map brings the preset back. The library has Mogup's own studio maps and maps by [Poly Haven](https://polyhaven.com/hdris)
under [CC0](https://polyhaven.com/license); more can be found by name or tag, for example `studio`. You can load your own 2:1
panorama, HDR or RGB EXR, up to 4096 × 2048 and 64 MB. The visible background is chosen separately.

On a photo background set the light by hand to match the photo.

## Glass and reflections

For a transparent object open **Material** and choose **Glass**.

- **Gloss** and **Interior blur** of the **Body** are independent. For a glossy surface with a frosted inside try 95% and
  75%. For a frosted surface lower the gloss.
- **Refraction** bends the photo and opaque objects behind the glass. A separate control blurs what is behind it.
- In a transparent PNG nothing is baked behind the glass, so refraction and the blur behind it are off. The print stays sharp.

**Nearby reflections** in **Light** sets how objects reflect each other. **Soft** adds a gentle tint from the two most visible
neighbors, without their artwork. **Detailed** captures the opaque neighbors for the four shiniest objects and updates when
you release the mouse. **Screen reflections when still** adds the visible surfaces once the camera stops and in export; it is off
at first.

## Screens and pages

The **Screen** category has websites, phones, tablets, laptops, posters and billboards. **Screen cascade** is a group of
planes for several pages.

Select a screen and upload up to 12 images: PNG, JPG or WebP, 12 MB each and 64 megapixels in total. In a cascade they are
spread from the selected screen and repeat in a circle. The wheel over a screen flips the pages, or scrolls a page longer than
the screen. Export saves a still picture: to show several pages, duplicate the frame.

## Generated photos and backgrounds

This part needs a connected ChatGPT and uses the limits of your subscription.

Open **Generate** and choose what to change:

- **Entire frame** redraws the photo around your objects. **Your logo and artwork are sent**: if they are visible in the frame,
  they are in the picture that both models get, the one that writes the prompt and the one that makes the image. The first one
  also sees your references. Mogup then compares the result with your frame. If the product and the artwork are still in place,
  it applies the image. If the model did not keep the artwork as it was, Mogup puts your original over it. If the artwork is
  missing, moved or redrawn, the angle or the shape is different, or something is in front of the object, it usually marks the
  image **Check frame**, keeps it in the list and says what to check. Artwork that is only missing is put back first. The check
  is approximate: compare the result with your frame before you export it. Read small lettering yourself before you use the
  image: wrong letters that look like the right ones can go unnoticed.
- **Background only** sends gray silhouettes and references, without your artwork. Objects and lettering come from the editor's
  own render.

If a logo is not public yet and you do not want to show it to a model, choose **Background only** or work without generation.
Do not press **Suggest** either: it sends a picture of the frame with the artwork in both modes.

**Photo style** sets the light and mood. There are ready styles, among them **Clean background**, **Daylight** and
**Direct light**. **Create style** makes your own from one to four pictures. Choosing a style sends nothing and changes nothing
until you generate. The model is not trained on your pictures.

One picture can take several minutes, and a series is made one by one. The percentage marked ≈ is an estimate from the time
passed. Keep the tab open; you can edit other frames meanwhile. A picture that passed the check is applied if you have not
changed the frame. One that did not is only for viewing, press Esc to leave it. Any result can be undone, and the original
frame is always in the list.

## Chat

The message field is at the bottom of every screen. Click the model's name to change the model and its effort.

- Ask for a mockup: "Make me a keychain mockup". Or for a change: "Make this lid red".
- To show which part you mean, point at it with the button next to the field, then write. Esc cancels.
- Attach photos or a video. The model gets the photos, or three frames of the video without sound.
- Dictation fills in the field, so you can correct the text before sending.

**No AI** mode covers the library, manual editing and short commands. [docs/AGENT.md](docs/AGENT.md) explains how to connect ChatGPT, Claude
Code or your own API address and what each of them receives.

## Ray tracing

The editor draws with Google Filament and does not need Blender. For a ray-traced picture Mogup uses Blender 4.5 (Cycles)
on your computer. It works only in the desktop app: in the browser these buttons are hidden. In **Auto** mode Cycles uses a supported graphics card if there is one and otherwise renders on the processor.

- **Windows x64.** Mogup takes Blender 4.5 from Program Files. If there is none, it downloads
  [Blender 4.5.18 LTS](https://download.blender.org/release/Blender4.5/) (about 398 MB), checks its SHA-256 and unpacks it into
  `%LOCALAPPDATA%\Mogup\Cycles`. Keep about 1.5 GB free. Administrator rights are not needed.
- **macOS and Linux.** Install Blender 4.5 LTS into its standard folder.
- **Any system.** The `MOGUP_BLENDER` environment variable with the full path to the program takes priority.

Under the camera compass there are two buttons: **Fast Render** is quick but rough, **Render HQ** is clean but slower. Press the
active one again to return to the editor's render. **Ray tracing on the canvas** in **Settings**, under **Rendering**, turns
the same view on and off. For export turn on **Ray tracing**.

## Versions and export

Open **Frame versions** to save the current state, compare it with an earlier one or go back. Restoring can be undone. The
portfolio, Home and the portfolio export show the frame as it is now, or its latest finished generation. **In portfolio**
next to a version fixes that version there instead.

One file is downloaded as it is, several come as a ZIP in order. Each frame can have its own size, from 240 to 3000 pixels per side.
**File size** in the export dialog makes the files larger than the frames: pick a long side of up to 8192 pixels, or 4096 with
ray tracing and on computers with 4 GB of memory. The other side follows the proportions of each frame.
A transparent PNG holds only the objects with their artwork, without background, shadows and overlays. JPG needs a background.
A very large series is split into several ZIP files. If one frame fails, the others are still saved and the dialog names the missing one.

## Where your work is stored

The installed app keeps projects, versions and pictures in [its own folder](README.md#your-files), which stays when you update or
remove the app.

In a browser they live in IndexedDB for the address you opened. Another port, browser profile or private window has
its own projects, and clearing the site data deletes them. Wait for the check mark at the top before closing; click it
to see where the case is stored. The chat, unsent attachments and undo steps are kept only while the tab is open. If the same case is
open in two tabs, the second one does not overwrite the first.

Export the frames that matter. [SECURITY.md](SECURITY.md) describes what goes over the network and when.
