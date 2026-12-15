#!/bin/sh
# The version a release of the app builds (release.yml): apps/web/package.json's, which the shell
# takes (tauri.conf.json's `version` names that file), and src-tauri/Cargo.toml's, which must be the
# same. Prints it. With a tag (v0.10.0) as the argument it also holds that the tag is v<version>,
# that CHANGELOG.md has its section (the release's notes, found now and not after the build), and
# that it is above every earlier `v*` tag: the release becomes Latest, which install.sh and the
# site download, so an older version must never take its place.
set -eu
cd "$(dirname "$0")/../../.."

package=$(jq -r '.version // empty' apps/web/package.json)
conf=$(jq -r '.version // empty' apps/web/src-tauri/tauri.conf.json)
cargo=$(sed -n '/^\[package\]/,/^\[/s/^version = "\(.*\)"$/\1/p' apps/web/src-tauri/Cargo.toml)

bad=0
case "$package" in
  '' | *[!0-9.]* | .* | *. | *..*) echo "apps/web/package.json's version '$package' is not x.y.z" >&2; bad=1 ;;
esac
if [ "$conf" != ../package.json ]; then
  echo "tauri.conf.json's version is '$conf', not ../package.json: the app has one version" >&2
  bad=1
fi
if [ "$cargo" != "$package" ]; then
  echo "src-tauri/Cargo.toml says ${cargo:-nothing}, apps/web/package.json says $package" >&2
  bad=1
fi

if [ $# -gt 0 ]; then
  if [ "$1" != "v$package" ]; then
    echo "the tag $1 is not v$package" >&2
    bad=1
  fi
  if ! grep -qx "## $package" CHANGELOG.md; then
    echo "CHANGELOG.md has no section \"## $package\"" >&2
    bad=1
  fi
  newest=$(git tag -l 'v[0-9]*' | sed 's/^v//' | grep -vx "$package" | sort -V | tail -n 1)
  if [ -n "$newest" ] && [ "$(printf '%s\n%s\n' "$newest" "$package" | sort -V | tail -n 1)" != "$package" ]; then
    echo "$package is not above the last release, $newest: raise the version" >&2
    bad=1
  fi
fi

[ $bad -eq 0 ] || exit 1
echo "$package"
