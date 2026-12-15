#!/bin/sh
# android-icons.sh <logo.svg>
# Draws the app's Android launcher icons from the lab's bird (brand/logo/logo.svg, never redrawn),
# into src-tauri/gen/android/app/src/main/res: the adaptive icon's foreground (the bird alone,
# inside the circle every launcher's mask keeps), its dark ground as a colour, and the square and
# round icons older launchers show as they are. The look is the macOS app's: the white bird on a
# near-black tile. Renders with brand/bin/html-shot (headless Chrome).
set -eu
[ $# -eq 1 ] || { sed -n '2,7s/^# \{0,1\}//p' "$0"; exit 2; }
logo=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
here=$(cd "$(dirname "$0")/.." && pwd)
res=$here/src-tauri/gen/android/app/src/main/res
shot=$here/../../../brand/bin/html-shot
[ -x "$shot" ] || shot=${HTML_SHOT:?set HTML_SHOT to brand/bin/html-shot}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "$logo" "$work/logo.svg"

# The ground: the macOS icon's tile.
ground='#0e0e10'

# The bird fills 73.7% of logo.svg's width and its middle sits at (48.55%, 49.7%) of the file
# (measured from its visible pixels). `page <name> <dp> <bird-dp> <shape>` lays the bird out so
# that it is <bird-dp> wide and its own middle is the icon's middle.
page() {
  name=$1 size=$2 bird=$3 shape=$4
  file=$(echo "$bird / 0.737" | bc -l)
  left=$(echo "$size / 2 - $file * 0.4855" | bc -l)
  top=$(echo "$size / 2 - $file * 0.497" | bc -l)
  case $shape in
    none) back='background:transparent' ;;
    square) back="background:$ground;border-radius:$(echo "$size * 0.22" | bc -l)px" ;;
    round) back="background:$ground;border-radius:50%" ;;
  esac
  cat >"$work/$name.html" <<EOF
<!doctype html><html><body style="margin:0;background:transparent">
<div style="position:relative;width:${size}px;height:${size}px;overflow:hidden;$back">
<img src="logo.svg" style="position:absolute;left:${left}px;top:${top}px;width:${file}px;height:${file}px">
</div></body></html>
EOF
}

# An adaptive icon is 108dp, of which a launcher shows a 72dp middle and keeps a 66dp circle
# whole; the bird is 48dp, two thirds of what shows, as on the macOS tile, so no mask comes near
# a wing. The old icons are 48dp, the bird 66% of the square and 58% of the circle.
page foreground 108 48 none
page square 48 31.7 square
page round 48 27.8 round

for density in mdpi:1 hdpi:1.5 xhdpi:2 xxhdpi:3 xxxhdpi:4; do
  dir=$res/mipmap-${density%%:*}
  scale=${density#*:}
  "$shot" "$work/foreground.html" "$dir/ic_launcher_foreground.png" 108 108 "$scale" --transparent >/dev/null
  "$shot" "$work/square.html" "$dir/ic_launcher.png" 48 48 "$scale" --transparent >/dev/null
  "$shot" "$work/round.html" "$dir/ic_launcher_round.png" 48 48 "$scale" --transparent >/dev/null
done

cat >"$res/values/ic_launcher_background.xml" <<EOF
<?xml version="1.0" encoding="utf-8"?>
<resources>
  <color name="ic_launcher_background">$ground</color>
</resources>
EOF
echo "icons written to $res"
