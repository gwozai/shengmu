#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist
stage=$(mktemp -d dist/.shengmu.XXXXXX)
trap 'rm -rf "$stage"' EXIT
out="$stage/Shengmu-Live"
mkdir -p "$out/vendor"
cp extension/background.js extension/overlay.js extension/panel.js extension/pcm.js extension/stream.js "$out/"
cp extension/panel.css extension/panel.html extension/icon*.png extension/manifest.json "$out/"
cp web/engine.mjs web/subtitles.mjs web/models.mjs web/languages.mjs web/logo.svg "$out/"
cp web/vendor/tinyasr.wasm web/vendor/LICENSE web/vendor/LICENSE-Silero web/vendor/credits.txt "$out/vendor/"
cp docs/extension.md "$out/README.md"
(cd "$stage" && zip -qr Shengmu-Live.zip Shengmu-Live)
mkdir -p dist/Shengmu-Live
cp -R "$out/." dist/Shengmu-Live/
mv "$stage/Shengmu-Live.zip" dist/
echo "Built dist/Shengmu-Live and dist/Shengmu-Live.zip"
