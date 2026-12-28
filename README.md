<p align="center">
  <a href="https://icons8.com/mogup"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="examples/Readme-mark-dark.svg">
    <img src="examples/Readme-mark-light.svg" alt="Mogup website" width="84">
  </picture></a>
</p>

<p align="center">
  <b>A 3D mockup editor with your own AI</b><br>
  Ask your agent for a scene, then change whatever you want by hand
</p>

<p align="center">
  <a href="https://github.com/icons8/mogup/releases/latest/download/Mogup-arm64.dmg"><img src="examples/Readme-get-mac.svg" alt="Download for Mac (Apple silicon)" height="44"></a>
  <a href="https://github.com/icons8/mogup/releases/latest/download/Mogup-Setup-x64.exe"><img src="examples/Readme-get-windows.svg" alt="Download for Windows (64-bit)" height="44"></a>
  <a href="https://github.com/icons8/mogup/releases/latest/download/Mogup-amd64.deb"><img src="examples/Readme-get-linux.svg" alt="Download for Linux (Ubuntu, Debian)" height="44"></a>
</p>

<p align="center">
  <a href="https://icons8.com/mogup"><picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="examples/Readme-window-still.webp">
    <img src="examples/Readme-window-demo.webp" alt="A logo file is dropped on a can in the Mogup editor, the can turns to copper, and Generate sets it down on water with splashes flying to all sides" width="900">
  </picture></a>
</p>

<p align="center">
  Created by <a href="https://github.com/Eugenius-S">Eugene Stepanov</a>, published by <a href="https://icons8.com">Icons8</a><br>
  Free and open source under <a href="LICENSE">Apache 2.0</a>, for Mac with Apple silicon, Windows 64-bit, Ubuntu and Debian
</p>

<p align="center">
  <a href="https://icons8.com/mogup">Website</a> &emsp;
  <a href="GUIDE.md">User&nbsp;guide</a> &emsp;
  <a href="#run-from-source">Run&nbsp;from&nbsp;source</a> &emsp;
  <a href="https://github.com/icons8/mogup/releases">All&nbsp;releases</a>
</p>

## What it does

Type what you want in the chat, like "Make me a keyring mockup" or "Turn the laptop by 12° and soften the shadow". It works
with ChatGPT (through the [Codex CLI](https://developers.openai.com/codex/cli/)), Claude Code, Gemini, MiniMax or an API
address of your own. [Some of them also make images](docs/AGENT.md#another-model): you can generate a background, and your objects
and artwork stay as they are. The library, manual editing and export work without a connected model.

- The library has 127 objects: packaging, bottles, mugs, stationery, business cards, badges, clothes, tote bags, phones,
  laptops, posters and billboards. It also has 23 ready compositions, and you can search
  [Poly Haven](https://polyhaven.com) for free 3D models.
- Put a logo, text, an image or a PDF page on an object and it wraps around the shape. Move, scale and rotate it right there.
- Every part of an object can have its own material: paper, metal, glass, plastic, fabric or a finish such as soft-touch
- Light a scene with a studio setup or a light map. Shadows pick up the background color, and objects reflect each other.
- For a whole series, start a case: all its frames share one logo and palette, and each frame has its own versions. Brand kits
  keep logos and colors for the next case.
- Export up to 8192 px, or up to 4096 px with ray tracing if you have Blender. Save a transparent PNG or a JPG, one frame or
  the whole series. Ray tracing works only in the desktop app.

<p align="center">
  <img src="examples/Readme-library.webp" alt="Mogup home screen: material samples, popular mockups and the message field" width="900">
</p>

## Made in Mogup

<!-- The gaps are a part of the pictures, so there are no spaces between the tags: both rows come out equally wide. -->
<p align="center"><img
  src="examples/Readme-material-soft.webp" alt="Green soda can with a soft-touch finish" width="33.33%" align="top"><img
  src="examples/Readme-material-chrome.webp" alt="Copper soda can with a polished chrome finish" width="33.33%" align="top"><img
  src="examples/Readme-material-flake.webp" alt="Red soda can with a flake finish" width="33.33%" align="top"><img
  src="examples/Readme-brand-set.webp" alt="Orange box, mug, green card and yellow can of one brand against a pink wall, with grapefruit and a pine branch" width="50%" align="top"><img
  src="examples/Readme-can-pines.webp" alt="Yellow soda can among grapefruit slices and pine branches" width="50%" align="top"></p>

All the objects here were rendered in Mogup. In the bottom two pictures, an image model drew the surroundings and the water drops.

### Example brand

<p align="center"><a href="examples/Stackbolt-example-brand.pdf"><img
  src="examples/Readme-example-brand.webp" alt="Six pages of the Stackbolt brand book: the cover, a set of branded objects, a billboard, stationery, a holographic box, a tote bag and a bottle" width="900"></a></p>

Stackbolt is a made-up brand, and all the objects on its pages were rendered in Mogup. Download the
[brand book as a PDF](examples/Stackbolt-example-brand.pdf), drop it into Mogup, select the pages and choose
**To the brand kit**. With ChatGPT connected, Mogup finds the logos and colors, and you can make your own mockups with them.

## Install

Download the file for your system from the [latest release](https://github.com/icons8/mogup/releases/latest)

| System | File | What to do |
| --- | --- | --- |
| macOS 13 or later, Apple silicon | `Mogup-arm64.dmg` | Open it and drag Mogup to Applications |
| Windows, 64-bit | `Mogup-Setup-x64.exe` | Run it. You don't need administrator rights |
| Ubuntu, Debian, amd64 | `Mogup-amd64.deb` | Run `sudo apt install ./Mogup-amd64.deb` in the folder with the file |

On an Intel Mac or any other system, [run the editor from source](#run-from-source)

<details>
<summary><b>What your system may ask on the first launch</b></summary>

- **macOS.** You'll be told that Mogup was downloaded from the Internet and asked if you want to open it. Press **Open**. The
  app is signed by Icons8 LLC and notarized by Apple.
- **Windows.** You may see a SmartScreen warning because the app is new. Press **More info**, check that the publisher is
  Icons8 LLC, then press **Run anyway**. The installer is signed, and Mogup opens when the installation ends.
- **Linux.** Open Mogup from the list of applications or run `mogup`. The package was tested on Ubuntu 24.04 and Debian 12.

</details>

<details>
<summary><b>Updating and removing Mogup</b></summary>

**Updating.** Mogup checks for new versions by itself. When one is ready, open **Settings**, then **General**, and press
**Restart and update**. If you see **Download new version** there, get the installer from the
[release page](https://github.com/icons8/mogup/releases/latest), quit Mogup and install the new version over the old one. Your
projects stay.

**Removing.** On a Mac, move Mogup from Applications to the Trash. On Windows, uninstall it in the system settings. On Linux,
run `sudo apt remove mogup`. Your projects stay in a [separate folder](#your-files). On Windows, Blender for ray tracing
stays too, about 900 MB. To free the space, delete `%LOCALAPPDATA%\Mogup\Cycles`.

</details>

## Run from source

You need desktop Chrome with WebGL 2 and [Node.js 24](https://nodejs.org). There's nothing to build and no npm
packages to install.

```sh
git clone https://github.com/icons8/mogup.git
cd mogup
node server.mjs
```

Then open http://127.0.0.1:49172. If that port is taken, the server prints another address.

To use your ChatGPT subscription in the chat, start the server with `node server.mjs --codex` instead

`index.html` also opens straight from disk, with the library, manual editing and export, but no connected models and no online
search

## Your files

The installed app keeps projects in its own folder. Delete the folder and your projects are gone.

| System | Folder |
| --- | --- |
| macOS | `~/Library/Application Support/Mogup Public/` |
| Windows | `%APPDATA%\Mogup Public\` |
| Linux | `~/.config/Mogup Public/` |

When you run from source, your projects are stored in the browser (IndexedDB) for the address you opened. Another port, browser
profile or private window has its own projects, and clearing the site data deletes them. The app and the browser don't see
each other's projects.

Export anything you want to keep. Nothing goes to a model until you connect one and send a request.
[SECURITY.md](SECURITY.md) describes what goes over the network and when.

## How it is made

Mogup is written in plain JavaScript. [Google Filament](https://github.com/google/filament) 1.53.4 does the rendering
in WebAssembly, and three.js helps with geometry. `server.mjs` serves the page on `127.0.0.1` and talks to the models. The
desktop app in `native/desktop` is the same editor in Electron.

| File | What's in it |
| --- | --- |
| [GUIDE.md](GUIDE.md) | The full user guide |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the editor is put together and what's planned |
| [docs/MODELS.md](docs/MODELS.md), [model-lab](model-lab/README.md) | How 3D models are made from drawings and sizes |
| [docs/AGENT.md](docs/AGENT.md), [docs/SCENE-CLI.md](docs/SCENE-CLI.md) | How to connect AI models and command-line agents |
| [UPDATES.md](UPDATES.md) | Desktop builds and signed updates |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to run the tests and send a change |

### Repository layout

| Folder | What's in it |
| --- | --- |
| `assets` | Fonts, icons, light maps, compiled materials and model data of the editor |
| `docs` | Documents for developers |
| `dot-runtime` | The connection of a personal Dot |
| `examples` | The example brand and the pictures of this page |
| `i18n` | Translations of the interface |
| `model-lab` | Sources and drawings of the 3D models |
| `native` | The desktop app and its icon |
| `pilot` | Ray tracing in Blender |
| `qa`, `release` | Checks of single features and of releases |
| `server` | Modules of the local server and of the desktop app. The server itself is `server.mjs` in the root |
| `src` | Scripts and styles of the page, loaded by `index.html` |
| `tests` | Node and browser tests of the editor |
| `ui-kits` | The source of the chat field |

## Contributors

Created by Eugene Stepanov ([@Eugenius-S](https://github.com/Eugenius-S))

With (the same list is in [CONTRIBUTORS.md](CONTRIBUTORS.md)):

- Pavel Malai ([@flagman](https://github.com/flagman))
- Sergey Golyshev ([@Serjiios](https://github.com/Serjiios))
- Pavel Putinikhin ([@GreatMedivack](https://github.com/GreatMedivack))
- Ilnur Kalimullin ([@kalimullin](https://github.com/kalimullin))

## License

[Apache License 2.0](LICENSE), copyright 2026 Icons8 LLC. Third-party code, fonts, light maps and drawings keep their own
licenses, listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Names of real products in the library belong to their owners
and only show which dimensions a model follows ([NOTICE](NOTICE)).

The interface icons belong to Icons8 and aren't covered by the Apache License. They're here only as a part of Mogup, so if you
make your own version of the app, [replace them](THIRD-PARTY-NOTICES.md#icons).
