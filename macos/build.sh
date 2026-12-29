#!/bin/bash
# Builds liquidglass.json from src/theme.json and src/theme.css, and
# liquidglass-translucent.json from the same sources plus src/translucent.css.
#
# Pass a folder to also write the themes there; T3 Code applies them live:
#   ./build.sh ~/.t3/userdata/themes
set -euo pipefail

root=$(cd "$(dirname "$0")" && pwd)
folders=("$@")

# build <output file> <jq filter over theme.json> <css file>...
build() {
  local name=$1 filter=$2 css theme folder
  shift 2

  # drop comments, blank lines and surrounding whitespace
  css=$(cd "$root/src" && cat "$@" | perl -0777 -pe 's{/\*.*?\*/}{}gs; s/\n\s*\n+/\n/g; s/^\s+|\s+\z//g')
  theme=$(jq --arg css "$css" "$filter | . + {css: \$css}" "$root/src/theme.json")

  printf '%s\n' "$theme" > "$root/$name"
  echo "Built $root/$name"
  for folder in ${folders[@]+"${folders[@]}"}; do
    # replace in one step, so the app never reads half a file
    cp "$root/$name" "$folder/.$name.tmp"
    mv "$folder/.$name.tmp" "$folder/$name"
    echo "Built $folder/$name"
  done
}

build liquidglass.json . theme.css

build liquidglass-translucent.json '
  .name = "Liquid Glass Translucent"
  | .description = "Liquid Glass on the macOS sidebar material (needs the app patch)"
  | (.colors, .variants.light).sidebar = "#00000000"
' theme.css translucent.css
