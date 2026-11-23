#!/usr/bin/env bash
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/app/build/generated/uiAssets"
deps="$root/app/build/ui-packages"
mkdir -p "$out" "$deps"
npm install --prefix "$deps" --no-audit --no-fund --ignore-scripts tailwindcss@3.4.17 chart.js@4.4.1 lucide@0.460.0
echo '@tailwind base; @tailwind components; @tailwind utilities;' > "$deps/input.css"
"$deps/node_modules/.bin/tailwindcss" -i "$deps/input.css" -o "$out/ui.css" --content "$root/app/src/main/assets/index.html" --minify
cp "$deps/node_modules/chart.js/dist/chart.umd.js" "$out/chart.js"
cp "$deps/node_modules/lucide/dist/umd/lucide.min.js" "$out/icons.js"
