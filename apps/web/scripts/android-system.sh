#!/bin/sh
# android-system.sh [--pinned] [--carry | --lean | --trial <address>]
# The two files a server on the phone is made of, from `phone-system/pins.json`: the whole system as
# one archive (`phone-system/Dockerfile`: Ubuntu, its tools, Node.js, Localix CLI) and localixd beside
# it, both packed with zstd. They are made into a folder of the cache
# (`~/.cache/localix-phone-system/out`, or $LOCALIX_PHONE_SYSTEM) and made again only when the pins or
# the Dockerfile change (`system.key` says of which they are). Every download is held to its SHA-256.
#
#   (nothing)   makes them, and says the size and SHA-256 `pins.json` is to name the system by
#   --pinned    as a release does: the system must be the one pinned; it is taken from where it is
#               published, and made here only while nothing is there
#   --carry     makes them and puts them into the servers plugin's assets (not kept in git), for a
#               build that carries them: Google Play's
#   --lean      takes them out of there, for a build that downloads them: the site's. Makes nothing
#   --trial <address>  makes them and says the environment of a build that downloads them from there
#               (`cd` to the folder, `python3 -m http.server 8790`; an emulator reaches this machine
#               at http://127.0.0.1:8790)
#
# Needs jq and curl; to make the system, Docker for linux/arm64, zstd too. LOCALIXD=<a program built
# for musl on arm64> takes that one, to try the app with a daemon not released yet; never a release.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
assets=$here/src-tauri/plugins/servers/android/src/main/assets
cache=${XDG_CACHE_HOME:-$HOME/.cache}/localix-phone-system
out=${LOCALIX_PHONE_SYSTEM:-$cache/out}
pins=$here/phone-system/pins.json
packed='system.tar.zst localixd.zst'

fail() { echo "android-system.sh: $1" >&2; exit 1; }
if command -v sha256sum >/dev/null; then sum() { sha256sum "$@" | cut -d' ' -f1; }; else sum() { shasum -a 256 "$@" | cut -d' ' -f1; }; fi
size() { wc -c <"$1" | tr -d ' '; }
pin() { jq -r ".$1" "$pins"; }

pinned='' then='' address=''
while [ $# -gt 0 ]; do
  case $1 in
    --pinned) pinned=1 ;;
    --carry | --lean) then=$1 ;;
    --trial) then=$1; address=${2:-}; [ -n "$address" ] || fail "--trial needs an address"; shift ;;
    *) fail "unknown: $1" ;;
  esac
  shift
done
[ -z "$pinned" ] || [ -z "${LOCALIXD:-}" ] || fail "a release takes no localixd of one's own"

if [ "$then" = --lean ]; then
  # The only copy is kept where the next --carry or --trial looks for it.
  if [ -f "$assets/system.key" ] && [ ! -f "$out/system.key" ]; then
    mkdir -p "$out"
    for file in $packed system.key; do mv "$assets/$file" "$out/$file"; done
  fi
  rm -rf "$assets"
  echo "android-system.sh: the build carries no system"
  exit 0
fi

# fetch <name of the pin>: its archive in the cache, downloaded once, checked every time.
fetch() {
  url=$(pin "$1.url") want=$(pin "$1.sha256")
  file=$cache/$(basename "$url")
  mkdir -p "$cache"
  [ -f "$file" ] || { curl -fsSL "$url" -o "$file.part" && mv "$file.part" "$file"; }
  [ "$(sum "$file")" = "$want" ] || { rm -f "$file"; fail "$url is not the one pinned"; }
}

# published: takes the pinned system from where it is published, or says that nothing is there.
published() {
  url=$(pin system.url)
  status=$(curl -sSL -o "$work/system.tar.zst" -w '%{http_code}' "$url") || fail "could not read $url"
  case $status in
    200) echo "android-system.sh: taken from $url" ;;
    404) return 1 ;;
    *) fail "could not tell whether $url is there (HTTP $status)" ;;
  esac
}

# build: the system, made here of what is pinned.
build() {
  fetch ubuntu; cp "$file" "$work/ubuntu.tar.gz"
  fetch node; cp "$file" "$work/node.tar"
  cp "$here/phone-system/Dockerfile" "$here/phone-system/sources" "$here/phone-system/apt.conf" "$work/"
  docker build --platform linux/arm64 --build-arg "LLX=$(pin llx.version)" --output "type=local,dest=$work/made" "$work"
  mv "$work/made/system.tar.zst" "$work/system.tar.zst"
  echo "android-system.sh: $(cat "$work/made/unpacked") bytes unpacked"
}

make() {
  mkdir -p "$out"
  if [ -n "${LOCALIXD:-}" ]; then cp "$LOCALIXD" "$work/localixd"; else fetch localixd; gunzip -c "$file" >"$work/localixd"; fi
  if [ -z "$pinned" ] || ! published; then build; fi
  rm -f "$out/system.key"
  zstd -19 -q -f "$work/localixd" -o "$out/localixd.zst"
  mv "$work/system.tar.zst" "$out/system.tar.zst"
  echo "$key" >"$out/system.key"
}

# What the system is made of: the pins but its own, which names what came out.
key=$({ jq -c 'del(.system)' "$pins"; cat "$here/phone-system/Dockerfile" "$here/phone-system/sources" "$here/phone-system/apt.conf"; } | sum | cut -c1-16)
[ -z "${LOCALIXD:-}" ] || key=$key-$(sum "$LOCALIXD" | cut -c1-8)
if [ "$(cat "$out/system.key" 2>/dev/null || true)" = "$key" ]; then
  echo "android-system.sh: made already ($key)"
else
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  make
fi
made=$(sum "$out/system.tar.zst")
echo "android-system.sh: $out/system.tar.zst, size $(size "$out/system.tar.zst"), sha256 $made"
if [ "$made" != "$(pin system.sha256)" ]; then
  [ -z "$pinned" ] || fail "this is not the system pinned ($(pin system.sha256)): publish that one at $(pin system.url), or pin this one under a new revision"
  echo "android-system.sh: pins.json names another system; a release needs this one's size and sha256 there"
fi

case $then in
  --carry)
    mkdir -p "$assets"
    for file in $packed system.key; do cp "$out/$file" "$assets/$file"; done
    echo "android-system.sh: the build carries the system" ;;
  --trial)
    echo "export LOCALIX_SYSTEM_URL=$address/system.tar.zst LOCALIX_SYSTEM_SHA256=$made LOCALIX_SYSTEM_SIZE=$(size "$out/system.tar.zst")"
    echo "export LOCALIX_LOCALIXD_URL=$address/localixd.zst LOCALIX_LOCALIXD_SHA256=$(sum "$out/localixd.zst") LOCALIX_LOCALIXD_SIZE=$(size "$out/localixd.zst")" ;;
esac
