#!/bin/sh
# The version a release names is the one Cargo.toml says: with a tag (v0.1.0) as the argument,
# the tag is v<that version>, and CHANGELOG.md has its section.
set -eu
cd "$(dirname "$0")/../../.."

cargo=$(sed -n 's/^version = "\(.*\)"$/\1/p' apps/desktop/Cargo.toml | head -n 1)

bad=0
if [ $# -gt 0 ] && [ "${1#v}" != "$cargo" ]; then
  echo "the tag $1 is not v$cargo" >&2
  bad=1
fi
# A release's notes are its CHANGELOG.md section: found now, not after the builds.
if [ $# -gt 0 ] && ! grep -qx "## $cargo" CHANGELOG.md; then
  echo "CHANGELOG.md has no section \"## $cargo\"" >&2
  bad=1
fi
[ $bad -eq 0 ] && echo "version $cargo"
exit $bad
