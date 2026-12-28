#!/bin/bash
# Builds liquidglass.json from src/theme.json and src/theme.css.
#
# Pass a folder to also write the theme there; T3 Code applies it live:
#   ./build.sh ~/.t3/userdata/themes
set -euo pipefail

root=$(cd "$(dirname "$0")" && pwd)
out="$root/liquidglass.json"

# drop comments, blank lines and surrounding whitespace
css=$(perl -0777 -pe 's{/\*.*?\*/}{}gs; s/\n\s*\n+/\n/g; s/^\s+|\s+\z//g' "$root/src/theme.css")
theme=$(jq --arg css "$css" '. + {css: $css}' "$root/src/theme.json")

printf '%s\n' "$theme" > "$out"
echo "Built $out"
for folder in "$@"; do
  # replace in one step, so the app never reads half a file
  cp "$out" "$folder/.liquidglass.json.tmp"
  mv "$folder/.liquidglass.json.tmp" "$folder/liquidglass.json"
  echo "Built $folder/liquidglass.json"
done
