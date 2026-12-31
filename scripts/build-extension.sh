#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist
stage=$(mktemp -d dist/.quickasr.XXXXXX)
trap 'rm -rf "$stage"' EXIT
out="$stage/QuickASR-Live"
mkdir -p "$out/vendor"
cp extension/background.js extension/overlay.js extension/panel.js extension/pcm.js extension/stream.js "$out/"
cp extension/panel.css extension/panel.html extension/icon*.png extension/manifest.json "$out/"
cp web/engine.mjs web/subtitles.mjs web/models.mjs web/languages.mjs web/logo.svg "$out/"
cp web/vendor/tinyasr.wasm web/vendor/LICENSE web/vendor/LICENSE-Silero web/vendor/credits.txt "$out/vendor/"
cp docs/extension.md "$out/README.md"
(cd "$stage" && zip -qr QuickASR-Live.zip QuickASR-Live)
mkdir -p dist/QuickASR-Live
cp -R "$out/." dist/QuickASR-Live/
mv "$stage/QuickASR-Live.zip" dist/
echo "Built dist/QuickASR-Live and dist/QuickASR-Live.zip"
