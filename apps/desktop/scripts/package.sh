#!/bin/sh
# Packs a release build for Linux: dist/localix-code-TARGET.tar.gz with the program and the licence,
# what install.sh downloads (macOS gets Localix Code.app instead, apps/desktop/scripts/bundle-macos.sh).
#   apps/desktop/scripts/package.sh target/release/localix-code x86_64-unknown-linux-gnu
set -eu
[ $# -eq 2 ] || { echo 'usage: apps/desktop/scripts/package.sh BINARY TARGET' >&2; exit 2; }
binary=$1
target=$2
# Taken from where the caller is, before the move to the repository's root.
case $binary in /*) ;; *) binary=$PWD/$binary ;; esac
cd "$(dirname "$0")/../../.."

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp "$binary" "$stage/localix-code"
chmod 0755 "$stage/localix-code"
cp LICENSE "$stage/LICENSE"
mkdir -p dist
tar -czf "dist/localix-code-$target.tar.gz" -C "$stage" localix-code LICENSE
echo "dist/localix-code-$target.tar.gz"
