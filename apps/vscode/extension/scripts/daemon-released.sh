#!/usr/bin/env bash
# The localixd a release is built for is released, before anything of that release is published
# (the daemon comes first, then the extension and the app: AGENTS.md, "How the repositories depend
# on each other"). The extension and the app speak the protocol of the SDK they are built with,
# and the SDK's version is the daemon's. They install `latest` from dl.localix.ai and fall back to
# npm, so the version must be on both and `latest` must not be older than it.
#
# With --wait, a daemon tagged at the same moment as the release is waited for: the check is asked
# again every DAEMON_PAUSE seconds (30 by default), twice a minute for <minutes>, and fails with
# the last reason when the time is up. Without it the check is asked once, as a gate run by hand
# expects. A manifest with no version fails at once, since waiting cannot mend it.
# Usage: daemon-released.sh [--wait <minutes>] <path to localixd/sdk/package.json>
# LOCALIXD_RELEASES and LOCALIXD_NPM override the two addresses, DAEMON_PAUSE the pause (tests).
set -euo pipefail

usage="usage: daemon-released.sh [--wait <minutes>] <localixd/sdk/package.json>"
minutes=0
if [ "${1:-}" = --wait ]; then
  minutes="${2:-}"
  shift 2 || true
fi
[[ "$minutes" =~ ^[0-9]+$ ]] || { echo "$usage" >&2; exit 2; }
manifest="${1:?$usage}"
releases="${LOCALIXD_RELEASES:-https://dl.localix.ai/localixd}"
npm="${LOCALIXD_NPM:-https://registry.npmjs.org}"
pause="${DAEMON_PAUSE:-30}"

version="$(jq -r '.version // empty' "$manifest")"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "no version in $manifest" >&2; exit 1; }

# One ask of both places: succeeds when the version is released, else says why in $why.
released() {
  curl -fsS --max-time 20 -o /dev/null "$releases/$version/SHA256SUMS" || {
    why="localixd $version is not on dl.localix.ai: release the daemon first (tag localixd-v$version), then run this again"
    return 1
  }
  latest="$(curl -fsS --max-time 20 "$releases/latest" | head -n 1 | tr -d '[:space:]')"
  [[ "$latest" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { why="dl.localix.ai's latest is not a version: '$latest'"; return 1; }
  newest="$(printf '%s\n%s\n' "$version" "$latest" | sort -V | tail -n 1)"
  [ "$newest" = "$latest" ] || {
    why="dl.localix.ai's latest is $latest, older than localixd $version this release is built for"
    return 1
  }
  curl -fsS --max-time 20 -o /dev/null "$npm/localixd/$version" || {
    why="localixd $version is not on npm: wait for localixd-npm.yml, or run it, before this release"
    return 1
  }
}

why=""
said=""
asks=$((1 + minutes * 2))
for ((ask = 1; ; ask += 1)); do
  if released; then
    echo "localixd $version is released (latest $latest)"
    exit 0
  fi
  ((ask < asks)) || break
  # Each reason once, as the daemon's release moves from one place to the next.
  [ "$why" = "$said" ] || { echo "waiting up to $minutes min: $why"; said="$why"; }
  sleep "$pause"
done
echo "$why" >&2
exit 1
