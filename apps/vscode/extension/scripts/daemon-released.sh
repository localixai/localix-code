#!/usr/bin/env bash
# The localixd this extension is built for is released, before anything is published (the
# daemon comes first, then the extension: AGENTS.md, "How the repositories depend on each other").
# The extension speaks the protocol of the SDK it is built with, and the SDK's version is the
# daemon's. The extension installs `latest` from dl.localix.ai and falls back to npm, so the
# version must be on both and `latest` must not be older than it.
# Usage: daemon-released.sh <path to localixd/sdk/package.json>
# LOCALIXD_RELEASES and LOCALIXD_NPM override the two addresses (tests).
set -euo pipefail

manifest="${1:?usage: daemon-released.sh <localixd/sdk/package.json>}"
releases="${LOCALIXD_RELEASES:-https://dl.localix.ai/localixd}"
npm="${LOCALIXD_NPM:-https://registry.npmjs.org}"

version="$(jq -r '.version // empty' "$manifest")"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "no version in $manifest" >&2; exit 1; }

curl -fsS --max-time 20 -o /dev/null "$releases/$version/SHA256SUMS" || {
  echo "localixd $version is not on dl.localix.ai: release the daemon first (tag localixd-v$version), then run this again" >&2
  exit 1
}

latest="$(curl -fsS --max-time 20 "$releases/latest" | head -n 1 | tr -d '[:space:]')"
[[ "$latest" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "dl.localix.ai's latest is not a version: '$latest'" >&2; exit 1; }
newest="$(printf '%s\n%s\n' "$version" "$latest" | sort -V | tail -n 1)"
[ "$newest" = "$latest" ] || {
  echo "dl.localix.ai's latest is $latest, older than localixd $version this extension is built for" >&2
  exit 1
}

curl -fsS --max-time 20 -o /dev/null "$npm/localixd/$version" || {
  echo "localixd $version is not on npm: wait for localixd-npm.yml, or run it, before the extension" >&2
  exit 1
}

echo "localixd $version is released (latest $latest)"
