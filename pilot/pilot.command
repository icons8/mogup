#!/bin/zsh
set -eu
cd -- "${0:A:h}/.."
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
d=dist/pilot
mkdir -p "$d/profile" "$d/test-profile"
if [[ ! -x "$d/Electron.app/Contents/MacOS/Electron" ]]; then
  mkdir -p "$d"
  zips=("$HOME"/Library/Caches/electron/*/electron-v45.8.2-darwin-arm64.zip(N))
  if (( ! ${#zips} )); then
    npm install --prefix "$d" electron@45.8.2 --no-audit --no-fund
    ln -s node_modules/electron/dist/Electron.app "$d/Electron.app"
  else
    ditto -x -k "$zips[1]" "$d"
  fi
fi
cp native/desktop/main.mjs "$d/"
# main.mjs finds its modules beside itself, as in the package. The list comes from its own imports.
for f in $(grep -oE "'\./[^/']+\.[cm]js'" native/desktop/main.mjs | tr -d "'" | sort -u); do
  for from in . server native/desktop pilot; do
    if [[ -f "$from/$f" ]]; then ln -sfn "../../$from/${f#./}" "$d/${f#./}"; fi
  done
done
if [[ -z "${MOGUP_BLENDER:-}" && -x "$d/Blender.app/Contents/MacOS/Blender" ]]; then
  export MOGUP_BLENDER="$PWD/$d/Blender.app/Contents/MacOS/Blender"
fi
exec "$d/Electron.app/Contents/MacOS/Electron" "$@" pilot
