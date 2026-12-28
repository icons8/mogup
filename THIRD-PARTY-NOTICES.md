# Third-party notices

The code of Mogup is licensed under the [Apache License 2.0](LICENSE). This repository also contains the third-party
components below. Each keeps its own license, which the license of Mogup does not change.

## Code and fonts in the repository

| Component | Version | License | Where | License text |
| --- | --- | --- | --- | --- |
| Google Filament (WebAssembly build, compiled materials) | 1.53.4 | Apache-2.0 | `assets/filament.js`, `assets/filament-data.js` and the compiled materials in `assets/` | `assets/FILAMENT-LICENSE.txt` |
| PDF.js | 5.4.624 | Apache-2.0 | `assets/pdf.min.mjs`, `assets/pdf.worker.min.mjs` | `assets/PDFJS-LICENSE.txt` |
| three.js (geometry and math; HDR and EXR loaders) | r180 | MIT | `assets/geometry.js`, `assets/hdri-codecs.js` | `assets/LICENSES.txt` |
| TinyEXR and OpenEXR (parts of the EXR loader) | n/a | BSD-3-Clause | `assets/hdri-codecs.js` | `assets/LICENSES.txt` |
| fflate | n/a | MIT | `assets/hdri-codecs.js` | `assets/LICENSES.txt` |
| assistant-ui, Radix UI, React, nanoid, react-textarea-autosize, @babel/runtime and others | listed in the notices | MIT | `assets/composer.js`, `ui-kits/demo.js` | `assets/COMPOSER-NOTICES.txt` |
| lucide-react | 1.94.0 | ISC, some icons MIT (Feather) | `ui-kits/demo.js` | below |
| BoardUI (components and theme) | n/a | MIT | styles of the editor | `assets/LICENSES.txt` |
| Vercel AI Elements, Prompt Input (changed) | commit 3f8282d | Apache-2.0 | `ui-kits/vendor/vercel-prompt-input.tsx` | `ui-kits/vendor/ai-elements.LICENSE`, `ui-kits/vendor/Apache-2.0.txt` |
| Prompt Kit, Prompt Input (changed) | from Agents Kit d84ecea | MIT | `ui-kits/vendor/agents-prompt-input.tsx` | `ui-kits/vendor/prompt-kit.LICENSE.md` |
| Inter | variable, Latin and Cyrillic | SIL OFL 1.1 | `assets/inter-*.woff2` | `assets/LICENSES.txt` |
| Geist ([vercel/geist-font](https://github.com/vercel/geist-font), npm `geist`) | 1.10.0, variable, Latin and Cyrillic | SIL OFL 1.1 | `assets/geist-wght-normal.woff2` | `assets/OFL.txt` |
| Special Gothic Condensed One ([AlistairMcCready/Special-Gothic](https://github.com/AlistairMcCready/Special-Gothic)) | static, Latin | SIL OFL 1.1 | `assets/special-gothic-condensed-one.woff2` | `assets/SPECIAL-GOTHIC-LICENSE.txt` |
| Roboto | variable, Latin and Cyrillic | SIL OFL 1.1 | `assets/roboto-*.woff2` | `assets/ROBOTO-LICENSE.txt` |
| [Google Fonts](https://fonts.google.com) (only the list of names is included) | downloaded when a person uses a font | SIL OFL 1.1, Apache-2.0 or Ubuntu Font Licence 1.0, by font | `assets/google-fonts.js` | the page of each font on Google Fonts |

What was changed in the two Prompt Input components is described in [ui-kits/KITS.md](ui-kits/KITS.md).

Build tools (Electron, esbuild, `@electron/packager`, Tauri and their dependencies) are not in the repository. Their
versions are in the lock files. Whoever distributes a built app also distributes Electron and Chromium with their
licenses.

## Icons

The icons in `assets/icons.js` (Forma Regular and Forma Light) and in `assets/logos/` (iOS Filled; `other.png` is
Forma Regular) belong to [Icons8](https://icons8.com). They are **not** covered by the Apache License 2.0. They are here only as a part of the Mogup
interface: do not take them out of Mogup or use them in your own projects. If you make your own version of the app, replace
them. To use Icons8 icons elsewhere, see the [Icons8 license](https://icons8.com/license).

The OpenAI, Anthropic and Google marks belong to their owners. They only name the services Mogup connects to.

## Light maps

`assets/hdri.js` holds prepared versions of nine maps from [Poly Haven](https://polyhaven.com/hdris), released under
[CC0](https://polyhaven.com/license): `studio_small_03`, `studio_small_08`, `studio_small_09`, `brown_photostudio_02`,
`photo_studio_loft_hall`, `royal_esplanade`, `forest_slope`, `venice_sunset`, `neon_photostudio`. The other maps
(`bank`, `strip`, `daylight`, `rim`, `stripe`, `silk`, `strips`, `key`, `side`, `line`) are Mogup's own.

## Models

The 3D models in `model-lab/` are built by the code of this repository from numeric parameters. They contain no 3D files,
photos or graphics of manufacturers. For most of them the dimensions come from public size sheets and drawings; the source
and the assumptions are named in [model-lab/CATALOG.md](model-lab/CATALOG.md) and in the `source` field of
`model-lab/products/*.json`. Products with an empty `source` are Mogup's own designs.

The meshes of the T-shirt, polo shirt, sweatshirt and hoodie in `assets/garments.js` were made for Mogup: cut patterns drawn
from public size tables were draped over a mannequin of its own. No outside meshes, scans or pattern files were used.

The names of real products and companies are trademarks of their owners, see [NOTICE](NOTICE).

`model-lab/sources/Blank_RSC.svg` is [Blank RSC](https://commons.wikimedia.org/wiki/File:Blank_RSC.svg) by Life of Riley,
in the public domain.

## Pictures

- `assets/style-*.jpg`: images generated with OpenAI's image model; prompts of three of them are in
  [examples/PhotoStyles-prompts.md](examples/PhotoStyles-prompts.md).
- `examples/`, `ui-kits/thumbs/` and `assets/swatch-*.webp`: renders and screenshots of Mogup itself. The brands
  on the products (mori, forma, noma, Onda and others) are made up for the demo.
- `examples/Readme-brand-set.webp`: rendered in Mogup, retouched with OpenAI's GPT Image, then extended with a Jasper AI tool.
- `examples/Readme-can-pines.webp`: the can was rendered in Mogup, the forest was generated with OpenAI's GPT Image, and
  Google's Nano Banana combined them and drew the water drops.
- `examples/Readme-window-demo.webp` and `examples/Readme-window-still.webp`: recorded in Mogup. The picture of the can
  on water at the end was generated with OpenAI's GPT Image from a Mogup render, and the copper around the logo was
  retouched afterwards.
  These four pictures (brand-set, can-pines, window-demo and window-still) only illustrate the README and are not
  covered by the Apache License 2.0.
- `examples/Stackbolt-example-brand.pdf` and `examples/Readme-example-brand.webp`: Stackbolt is a made-up brand. The objects
  were rendered in Mogup; some pages combine several renders, with shadows and light added afterwards. No image model was
  used. The PDF embeds subsets of Geist and Geist Mono ([vercel/geist-font](https://github.com/vercel/geist-font)),
  SIL OFL 1.1, the license text is in `assets/OFL.txt`.
- `examples/Readme-get-*.svg`: the Apple, Windows and Linux marks come from [Simple Icons](https://simpleicons.org), CC0 1.0.
  The marks belong to their owners.
- `native/icon/`, `examples/Readme-mark-*.svg`, `native/tauri-metal/icons/`, `native/tauri-metal/ui/logo.svg`: the logo
  of Mogup. It is not covered by the Apache License as a trademark.

## lucide-react 1.94.0

    ISC License

    Copyright (c) 2026 Lucide Icons and Contributors

    Permission to use, copy, modify, and/or distribute this software for any
    purpose with or without fee is hereby granted, provided that the above
    copyright notice and this permission notice appear in all copies.

    THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
    WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
    MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
    ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
    WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
    ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
    OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

    ---

    The following Lucide icons are derived from the Feather project:

    airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

    The MIT License (MIT) (for the icons listed above)

    Copyright (c) 2013-present Cole Bemis

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.
