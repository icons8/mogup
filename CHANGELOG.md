# Changelog

What changes for people who use Mogup, version by version. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Public versions start at 0.3.0;
[UPDATES.md](UPDATES.md#version-numbers) explains the numbers.

## 0.3.2 - 2026-12-31

If you already have Mogup 0.3.0 or 0.3.1, quit it and install the new version over the old one. Your projects stay.

### Added

- **Dismiss** next to **Fix** hides the notice that your work isn't being saved. "Not saved" in the top bar brings the fix
  back.

### Fixed

- **No false alarm about saving.** Mogup no longer says that your work isn't being saved when only its own count of saves is
  off.
- **Undo keeps an image that came from the chat meanwhile.** Taking back a brand kit or a move leaves the image in Variants, and
  a deleted frame comes back with its image. An answer in the chat or a suggested idea no longer removes Undo.
- **Closing Mogup keeps an image that has come from the chat** while the question before closing was open.
- **A finished image takes nothing out of your hand.** A half-typed size stays in its field, and so does an angle when the image
  comes from the chat. A mockup dragged on Board or in Portfolio stays under the pointer.
- **Final works for old projects** with the first phone and laptop.
- **The image model is told to keep the print on the product.** It now sees the logo, lettering or label, also when you ask for
  a new angle or a new position. If it still leaves the print out in the same view, Mogup puts the real one back and asks you
  to check the frame. A print the model kept at its place is no longer drawn a second time over it. When you ask in the
  Generate panel to change or remove the print, your request stands.
- **A closer check of pale and small lettering after generation.** Mogup now also compares such lettering with the frame
  it sent and usually holds the image with **Check frame** when the line is gone or clearly different. Read small lettering
  yourself before you use the image: wrong letters that look like the right ones can go unnoticed.
- **Glints hold back an image less often.** If the print on a glass or glossy product is in place, Mogup applies the image and
  shows a hint to look for marks that are not yours. White print on a white glint can still get **Check frame**, even when it
  is right.
- **SVG with a button.** Add artwork takes an SVG file, as dropping it on the object already did. So do the buttons that add a
  sticker, a background, an overlay or a picture for a screen.
- **Large exports go easier on the graphics card.** Mogup draws a picture such as 8192 px in parts and now lets the card catch
  up between them. On an old or slow card such an export can still stop: choose a smaller size there.
- **Progress of a generation** stays below 100 % until the image is in the frame. Before, it could go on to 122 %.
- **Names in full and in your language.** Headings in the library and the kinds of glass are translated, and long names in the
  Light panel are no longer cut.
- **What a generation sends.** The guide now says plainly that **Entire frame** sends your logo and artwork to the models, and
  how to keep a logo that is not public yet away from them.

## 0.3.1 - 2026-12-29

If you already have Mogup 0.3.0, quit it and install the new version over the old one. Your projects stay.

### Added

- **Board.** The mockups of a case and your own pictures on one sheet, with the logo and the colors of the brand. Choose the
  proportions, columns and rows, a light, dark or colored background, and drag tiles to swap them. Save it as PNG, JPG or a PDF
  with a vector logo, or ask for a board in the chat.
- **46 new mockups.** Pouches, bags and tubes, magazines, envelopes and cards, stickers, framed posters, keyrings, candy and
  soap, a cap, a watch, a monitor, a laptop, a roll-up banner, signs and a shop front.
- **Things that open.** Boxes, folders, bottles, notebooks and envelopes open with a slider or by a word in the chat.
- **Liquid in glass.** Fill a glass, a bottle or a vial: color, level and dispersion, in the editor and in renders.
- **Mogup in your language.** A connected agent translates the interface. A translation is one file: edit it, share it or send
  it to GitHub.
- **Orthographic projection** of the camera, on the canvas and in exports, as bright as the perspective view.
- **Brand books in PDF.** Mogup finds the logo, the fonts and the colors in the file itself, without a model.
  The Stackbolt example brand is there to try it: `examples/Stackbolt-example-brand.pdf`.
- **Boxes and bottles by their size.** Give the chat the dimensions of a plain box, a mailer or a bottle, and it builds the
  object without a link or a drawing.
- **Neck strap for badges**, with a color and artwork of its own.
- **HEIC and TIFF photos** open on a Mac.
- **Screen glare.** Turn the reflection on a phone, tablet, laptop, monitor or watch on or off.

### Changed

- **A case opens on Board.** Grid and Portfolio are next to it.
- **Light of the library.** Every model and composition is lit by one source, either lamps or a light map, so colors are
  denser and glass and metal get a clear highlight. Projects you have already saved keep their light.
- **One light at a time.** A new frame opens with Product studio. An HDRI you choose replaces the preset, a preset replaces the
  HDRI, and the Light panel shows which one is on, with a button back to the preset.
- **Colors of the library.** Brighter accents, and every card on the same light backdrop. A mockup opens on the backdrop of
  its card.
- **Lighter window.** The sidebar is white, cards have a thin line around them, and small pictures have smooth edges. In the
  dark theme library cards are dimmed; an opened mockup keeps its exact colors.
- **Fast Render and Render HQ** repeat the light, the backdrop and the long highlights of the editor in new projects.
  Screens, laptops and fabric in Render HQ are closer to the editor too.
- **Motion.** Menus, side panels, groups, switches and axes move smoothly instead of jumping, and so do Board, Portfolio and
  settings. Nothing moves if your system asks for less motion.
- **Portfolio.** Drag a photo to any place on the page. Undo, redo and Escape work there too.
- **Turning.** Objects and the camera turn in steps of 10°. Hold Alt to turn by whole degrees.
- **Ray tracing on the canvas** starts when your hand rests, even with the button still down.
- **Speed.** Glass and light maps open faster, and small pictures no longer hold up a click.
- **Any material on any part**, in the Material panel and through the chat: textiles on a box, for example, or metal on paper and
  caps. The ones that suit the part come first. Only screens stay screens. A saved project keeps its look until you change the
  material or move a slider.
- **Floor.** Objects stop at the floor when you move or turn them, and the floor stays in place.
- **Shadows** take the color of the object that casts them.
- **Projects from 0.3.0** can look a little different: the glass of Water glass and Glass mug is clear, City light and Pillar
  have a glare, screens have no wave, Enamel mug has a smooth rim, and Frosted tea bottle has a wall without facets, so a logo
  lies flat on it. Their shadows stay as they were. Only the Mori Tea example gets the colored shadow, if you have not opened it
  before.

### Fixed

- A picture from ChatGPT goes into the frame by itself when the product and its artwork are in place. Before, almost every one
  waited for your check.
- An image you asked for in the chat goes into the frame when the view is right, also with glints on a glossy product: your logo
  is put back in its place, and a hint asks you to look for marks that are not yours. The same now works in the panel for a
  product without a logo.
- An image from the chat with a different view stays in Generations as **Check frame**, with the reason. So does one you asked
  for with a hand or something else in front of the product: it stays as it came, without your logo over it. Before, it was lost.
- A picture made by ChatGPT is no longer lost when the connection drops and comes back.
- Artwork dragged past the side of a bottle stops at the visible edge.
- Logos, text and pictures that overlap on one side keep the order of the editor in Render HQ.
- Photos over 12 MB are made smaller instead of refused.
- New artwork on a box or a notebook keeps its proportions, also when it is turned.
- In an orthographic view, new artwork on an object turned sideways or backwards goes on the side you see, as in perspective.
- The names of your files stay out of requests to the AI model. It gets a number and the role of each picture. A file name you
  write in the chat yourself is still sent.
- An answer in the chat to a request without AI follows you to the new frame.
- After the graphics card stops, a button saves the work and restarts Mogup.
- Left and right in the chat are as you see them on the screen.
- Mogup recognizes more kinds of damage to its project files and offers to start with new ones. The old folder is kept.
- After a full disk, light maps connect again together with your projects, without a restart.
- Renaming a frame no longer takes the generated picture off it. Pictures lost this way before come back.
- The light map in the Light panel is marked as chosen when it is the only light of the frame.
- A message in the chat that you have not sent is kept when you close Mogup or go Home.
- Claude Code and Gemini work behind a proxy, and more failures come with a clear reason.

## 0.3.0 - 2026-12-28

The first open release.

### Added

- **Library.** 81 models: packaging, bottles, mugs, stationery, cards, badges, clothes, bags, devices, posters and billboards,
  plus 23 ready compositions. Search for free Poly Haven models.
- **Artwork.** Logos, text, pictures, SVG and PDF pages on the surface of an object, with wrapping around its sides. A back
  label with a barcode. Several pages on one screen.
- **Fonts.** Text in any of 1,900+ Google Fonts or a font installed on your computer, with a choice of weight and italic.
- **Materials.** Paper, metal, glass, plastic, fabric and special finishes for each part of an object.
- **Light.** Studio setups, light maps from the library or your own HDR and EXR, shadows tinted by the background, reflections
  between objects.
- **Cases and brand kits.** One logo and palette for a series of frames. Versions of each frame.
- **Export.** PNG with transparency or JPG, one frame or the whole series, up to 8192 pixels on the long side. Ray tracing in
  Blender 4.5, up to 4096 pixels.
- **Chat with a model, if you connect one.** ChatGPT through the Codex CLI, Claude Code, Gemini, MiniMax or your own API
  address. Changes by description, generated photos and backgrounds. The library, manual editing and export
  work without a model.
- **Desktop app** for macOS with Apple silicon, 64-bit Windows, and Debian or Ubuntu on x64. The editor also runs from source in
  Chrome.
