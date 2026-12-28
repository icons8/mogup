# Mogup 3D Probe

The full editor is described in the [guide](../../GUIDE.md#run-the-editor).

In a single Tauri window, buttons and gestures control native Google Filament. The build contains one mug from `model-lab/models/mugClassic.glb`. The probe works separately from the editor and does not open projects.

- `ui/index.html` sends the angle and the color to the `pose` command in `src/main.rs`.
- `src/mug.h` loads the GLB, sets up the camera, materials and light, draws the frame and frees the resources. Both systems share this code.
- `src/viewport.mm` connects Metal through a CAMetalLayer under WKWebView on macOS. `src/window_win.cpp` passes the HWND to Vulkan on Windows. Whether the scene is visible under WebView2 has not been checked yet.

## App icons

The originals are in [native/icon](../icon). For Mac, the macOS Default variant was exported from `mogup icon.icon` in Icon Composer. `icons/icon.icns` contains 128, 256 and 512 point sizes at 1× and 2×. macOS builds the smaller variants itself. When the 16 and 32 point sizes were added explicitly, Finder on the test Mac drew a second frame. The `bundle.sh` script copies the icon before the app is signed. For Windows, `icons/icon.ico` with sizes from 16 to 256 pixels was built from `mogup icon-iOS-Default-1024@1x.png`. `icons/icon.png` is a copy of the 128 × 128 variant for Tauri. Export these files again when the originals change.

To rebuild the Mac icon, run the commands below from the project root. The script extends the edge of the artwork under the system mask, so that no white hairlines appear in the Dock. Compare the icon of the built app on a light and a dark background, because the system mask is not applied when you view the ICNS file itself.

```sh
work=$(mktemp -d)
"/Applications/Icon Composer.app/Contents/Executables/ictool" "$PWD/native/icon/mogup icon.icon" --export-image --output-file "$work/mac.png" --platform macOS --rendition Default --width 1024 --height 1024 --scale 2
swift native/tauri-metal/iconset.swift "$work/mac.png" "$work/mogup.iconset"
iconutil -c icns -o native/tauri-metal/icons/icon.icns "$work/mogup.iconset"
```

## What was checked

On a Mac with Apple M5 we ran the standalone debug build, changed the color, rotated the model with the buttons and with a gesture, resized the window and reset the settings. The check was repeated after the code was split. In development mode we changed the title and reloaded the window without rebuilding the executable. Reloading the page returns the color and the angle to their initial values.

For Windows x64 the C++ was compiled to COFF on a Mac with LLVM-MinGW and the headers of the Filament Windows SDK, and `cargo check --locked --target x86_64-pc-windows-gnu --features custom-protocol` was run. That check does not link the MSVC libraries and does not start the app. Smoothness, the full editor, React, the chat and export were not checked in the probe.

## Repeat it

Run from this folder, with Rust and [Filament 1.53.4](https://github.com/google/filament/releases/tag/v1.53.4) for the target system installed. The `FILAMENT_SDK` variable points to the folder with `include` and `lib`.

A Mac arm64 needs the Xcode tools. The local signature is ad hoc. [macOSPrivateApi](https://v2.tauri.app/reference/config/#macosprivateapi) is enabled for transparency. Reconsider this way of layering before publishing in the Mac App Store.

```sh
export FILAMENT_SDK="/path/to/filament"
./bundle.sh
open dist/Mogup-3D-Probe.app
```

To edit the interface, run `python3 -m http.server 49278 --bind 127.0.0.1 --directory ui` from this folder in a separate terminal. In the terminal with the SDK configured run `cargo run --locked`. After changing HTML, styles or JS reload the window with Cmd+R or Ctrl+R. Changes to Rust, C++ and the embedded GLB need a rebuild. The standalone version also has to be rebuilt after interface changes.

On Windows x64 the following run still has to be checked with MSVC, the Windows SDK, WebView2 and a video driver with Vulkan. The build expects the Filament libraries in `lib/x86_64/md`.

```powershell
$env:FILAMENT_SDK = 'C:\SDK\filament'
cargo run --locked --target x86_64-pc-windows-msvc --features custom-protocol
```

Before moving the editor over, check linking, the visibility of the mug under the interface, rotation with the mouse, color, reset, resizing, moving between displays with different scales and starting again after closing. An empty background after a successful render call means that WebView2 layering failed the check.
