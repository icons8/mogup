#!/bin/sh
set -eu
cd "$(dirname "$0")"
cargo build --locked --features custom-protocol
out="dist/Mogup-3D-Probe.app"
mkdir -p "$out/Contents/MacOS" "$out/Contents/Resources"
cp "${CARGO_TARGET_DIR:-target}/debug/mogup-metal" "$out/Contents/MacOS/mogup-new"
mv -f "$out/Contents/MacOS/mogup-new" "$out/Contents/MacOS/mogup"
cp Info.plist "$out/Contents/Info.plist"
cp icons/icon.icns "$out/Contents/Resources/icon.icns"
codesign -s - --force "$out"
