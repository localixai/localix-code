#!/bin/sh
# android-proot.sh
# Makes the proot the app ships for its servers on the phone (src-tauri/gen/android/app/src/main/
# proot/arm64-v8a): Termux's Android builds of proot, its loader, libtalloc and libandroid-shmem,
# each package checked against its pinned SHA-256, unpacked, and renamed to lib*.so so Android
# unpacks them into the app's native library folder, the one place it lets an app start a program
# from. proot asks for libtalloc.so.2, a name the APK cannot carry; the name is shortened in place
# (the same bytes, a shorter string ended by its NUL). Prints each file's SHA-256 when done.
# proot is GPL-2.0 (https://github.com/termux/proot), talloc LGPL-3.0, libandroid-shmem BSD-3.
set -eu
[ "${1:-}" = "" ] || { sed -n '2,9s/^# \{0,1\}//p' "$0"; exit 2; }
here=$(cd "$(dirname "$0")/.." && pwd)
out=$here/src-tauri/gen/android/app/src/main/proot/arm64-v8a
pool=https://packages.termux.dev/apt/termux-main/pool/main
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# name, path in the pool, SHA-256 (from the repository's Packages index, 2026-12-05).
fetch() {
  curl -fsSL -o "$work/$1.deb" "$pool/$2"
  got=$(shasum -a 256 "$work/$1.deb" | cut -d' ' -f1)
  [ "$got" = "$3" ] || { echo "$1: checksum $got, not $3" >&2; exit 1; }
  mkdir -p "$work/$1"
  (cd "$work/$1" && tar xf "../$1.deb" && tar xf data.tar.xz)
}
fetch proot p/proot/proot_5.1.107.104_aarch64.deb \
  deecd14c8f2e05f2235d9edddc211ba288033091e10dbc06c0619a5af6f064db
fetch talloc libt/libtalloc/libtalloc_2.5.0_aarch64.deb \
  556591f43bb773ad8777e1a29522640866a55f95dab71914418b94a8c58ad5a7
fetch shmem liba/libandroid-shmem/libandroid-shmem_0.7_aarch64.deb \
  0da3a24d558b93c92bcf8d611e0826a99ff96e396b148e6cdf33b47c47c57ff6

usr=data/data/com.termux/files/usr
mkdir -p "$out"
cp "$work/proot/$usr/bin/proot" "$out/libproot.so"
cp "$work/proot/$usr/libexec/proot/loader" "$out/libproot-loader.so"
cp "$work/talloc/$usr/lib/libtalloc.so.2.5.0" "$out/libtalloc.so"
cp "$work/shmem/$usr/lib/libandroid-shmem.so" "$out/libandroid-shmem.so"
for lib in libproot.so libtalloc.so; do
  perl -pi -e 's/libtalloc\.so\.2\0/libtalloc.so\0\0\0/g' "$out/$lib"
done
chmod 644 "$out"/*.so
shasum -a 256 "$out"/*.so
