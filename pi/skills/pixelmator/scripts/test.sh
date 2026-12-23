#!/bin/bash
set -eu
cd "$(dirname "$0")"
d=$(mktemp -d "${TMPDIR:-/tmp}/pxm.XXXXXXXX")
trap 'rm -rf "$d"' EXIT
pxm="$PWD/pxm.swift"
cd "$d"
src="folder 'test'.png"
sips -s format png /System/Library/CoreServices/CoreTypes.bundle/Contents/Resources/GenericFolderIcon.icns --out "$src" >/dev/null
before=$(shasum "$src")
reject() {
  if "$pxm" edit "$src" "$@"; then echo "Expected failure: $*" >&2; exit 1; fi
}
"$pxm" inspect "$src"
reject -o "$src"
reject --exposure 401 -o bad.png
reject --resize '2x3;quit' -o bad.png
reject --remove-background -o bad.jpg
reject --crop 0,1,0,50 -o bad.png
test ! -e bad.png
"$pxm" edit "$src" --crop 10,10,800,400 --exposure 25 --contrast 10 --temperature -5 --saturation 5 --vibrance 4 --highlights -10 --shadows 10 --resize 320x -o preview.png
sips -g pixelWidth -g pixelHeight preview.png | grep -q 'pixelHeight: 160'
sips -g pixelWidth preview.png | grep -q 'pixelWidth: 320'
"$pxm" edit "$src" --resize 300x200 -o export.jpg
sips -g format export.jpg | grep -q 'format: jpeg'
sips -g pixelWidth export.jpg | grep -q 'pixelWidth: 300$'
sips -g pixelHeight export.jpg | grep -q 'pixelHeight: 200$'
"$pxm" edit "$src" --crop 10,10,800,400 --resize 320x -o neutral.png
sips -s format bmp neutral.png --out neutral.bmp >/dev/null
sips -s format bmp preview.png --out adjusted.bmp >/dev/null
if cmp -s neutral.bmp adjusted.bmp; then echo 'Slider edits had no effect' >&2; exit 1; fi
"$pxm" edit "$src" --enhance --denoise 10 -o enhanced.webp
sips -g format enhanced.webp | grep -q 'format: webp'
test "$before" = "$(shasum "$src")"
test -z "$(find . -name '.pxm-*')"
echo PASS
