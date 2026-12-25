#!/usr/bin/env bash
# Puts a release's files on dl.localix.ai, by the wrangler installed beside it (release.yml and
# localixd-release.yml; `r2 object put` to the bucket R2_BUCKET, read back at DOWNLOADS).
#
# A version's files are never replaced, and what names the version (the app's manifest, the daemon's
# `latest`) goes last. An upload that broke halfway is finished by a re-run: what is there already
# is downloaded and compared, the same bytes are left as they are, and other bytes stop the run
# before anything goes up. A re-run of an older release stops too: the newest version named there is
# never taken back to an older one.
#
# Usage: release-upload.sh app|localixd <version> <folder>
# WRANGLER overrides the wrangler run (tests).
set -euo pipefail

usage='usage: release-upload.sh app|localixd <version> <folder>'
product="${1:?$usage}"
version="${2:?$usage}"
folder="${3:?$usage}"
[ -n "${CLOUDFLARE_API_TOKEN:-}" ] || { echo "the secret CLOUDFLARE_API_TOKEN is not set" >&2; exit 1; }
[ -n "${CLOUDFLARE_ACCOUNT_ID:-}" ] || { echo "the secret CLOUDFLARE_ACCOUNT_ID is not set" >&2; exit 1; }
wrangler="${WRANGLER:-$(dirname "$0")/node_modules/.bin/wrangler}"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

kept='public, max-age=31536000, immutable'
text='text/plain; charset=utf-8'

# put <key> <file> <content type> <cache control>
put() {
  "$wrangler" r2 object put "$R2_BUCKET/$1" --file="$2" --content-type="$3" --cache-control="$4" --remote
}

# Downloads what is at a key into $scratch/there; fails when nothing is. An answer that says
# neither ends the run. The query keeps a cached answer out of it, an earlier attempt's included.
fetch() {
  local seen
  seen="$(curl -s -o "$scratch/there" -w '%{http_code}' \
    "$DOWNLOADS/$1?run=${GITHUB_RUN_ID:-0}-${GITHUB_RUN_ATTEMPT:-0}")" || seen="none, curl failed"
  case "$seen" in
    200) return 0 ;;
    404) return 1 ;;
    *) echo "could not tell whether $1 is there (HTTP $seen)" >&2; exit 1 ;;
  esac
}

# Whether a file of the version is there already, and is this one; another one ends the run.
there() {
  fetch "$1" || return 1
  cmp -s "$scratch/there" "$2" || {
    echo "$1 is on dl.localix.ai already with other bytes: a version is never replaced" >&2
    exit 1
  }
  echo "$1 is there already, the same"
}

# Ends the run when the version named there, $1, is above the one going up.
not_older() {
  [[ "$1" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "the version named there is '$1'" >&2; exit 1; }
  [ "$(printf '%s\n%s\n' "$1" "$version" | sort -V | tail -n 1)" = "$version" ] || {
    echo "$product $1 is out already: $version is not put over it" >&2
    exit 1
  }
}

# The app: each platform's file of the version, then the signed manifest every app reads anew.
app() {
  local base=localix-code/app name kind
  if fetch "$base/manifest.json"; then
    not_older "$(jq -r '.apps["darwin-aarch64"].version // empty' "$scratch/there")"
  fi
  # Every file is asked about before the first goes up.
  local missing=()
  for name in Localix-Code-macos.zip Localix-Code-android.apk; do
    # A release may have no phone's app; the Mac's is always there.
    [ "$name" = Localix-Code-macos.zip ] || [ -f "$folder/$name" ] || continue
    there "$base/$version/$name" "$folder/$name" || missing+=("$name")
  done
  # An empty list under `set -u` is an error in the Mac's own bash 3.2, hence the `+`.
  for name in ${missing[@]+"${missing[@]}"}; do
    kind=application/zip
    [ "$name" != Localix-Code-android.apk ] || kind=application/vnd.android.package-archive
    put "$base/$version/$name" "$folder/$name" "$kind" "$kept"
  done
  put "$base/manifest.json.sig" "$folder/manifest.json.sig" "$text" no-cache
  put "$base/manifest.json" "$folder/manifest.json" application/json no-cache
}

# The daemon: the version's folder, whose SHA256SUMS goes last and so says the folder is whole,
# then the installer and `latest`.
localixd() {
  local at="localixd/$version" file kind
  if fetch localixd/latest; then
    not_older "$(tr -d '[:space:]' < "$scratch/there")"
  fi
  if ! there "$at/SHA256SUMS" "$folder/SHA256SUMS"; then
    # Every file is asked about before the first goes up.
    local missing=()
    for file in "$folder/localixd-$version"-*.gz "$folder"/{THIRD_PARTY_NOTICES.txt,SHA256SUMS.sig}; do
      there "$at/${file##*/}" "$file" || missing+=("$file")
    done
    for file in ${missing[@]+"${missing[@]}"} "$folder/SHA256SUMS"; do
      kind="$text"
      [ "$file" = "${file%.gz}" ] || kind=application/gzip
      put "$at/${file##*/}" "$file" "$kind" "$kept"
    done
  fi
  put install.sh "$folder/install.sh" "$text" no-cache
  put localixd/latest "$folder/latest" "$text" no-cache
}

case "$product" in
  app | localixd) "$product" ;;
  *) echo "$usage" >&2; exit 2 ;;
esac
