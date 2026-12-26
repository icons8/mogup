#!/bin/sh
set -eu
src=$(cd "$(dirname "$0")" && pwd)
sdk=$(cd "${1:?Pass the Filament 1.53.4 folder for Mac arm64}" && pwd)
out=$(mktemp -d)
trap 'rm "$out"/label.filamat "$out"/smoke 2>/dev/null || true; rmdir "$out"' EXIT
cd "$out"
"$sdk/bin/matc" -p desktop -a metal -o label.filamat "$src/label.mat"
clang++ -std=c++17 "$src/smoke.cpp" -o smoke -isystem "$sdk/include" -L"$sdk/lib/arm64" \
  -lfilament -libl -lbackend -lfilabridge -lfilaflat -lutils -lbluegl -lbluevk -lvkshaders -lsmol-v \
  -framework Cocoa -framework Metal -framework QuartzCore -framework CoreVideo -framework OpenGL
./smoke
