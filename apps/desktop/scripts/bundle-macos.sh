#!/bin/sh
# Builds Localix Code.app around a release build: the program as the app's executable, its icon and
# Info.plist (apps/desktop/packaging/macos) and the version Cargo.toml says. The app is all there
# is to install, and it puts nothing anywhere else.
#   apps/desktop/scripts/bundle-macos.sh [target/release/localix-code] [out-dir]
# Signed ad hoc, so the system runs it here, unless LOCALIX_CODE_SIGN names an identity
# ("Developer ID Application: …"): then it is signed with that, with a secure timestamp, and a
# signature that fails is an error, never a quiet fall back to ad hoc. Notarization is not done
# here: it is apps/desktop/scripts/dmg.sh.
# An app signed ad hoc is a build of this tree, not the released app, and has its own bundle id
# (`.dev` after the released one): macOS keeps what the person allowed an app (the Documents
# folder, for the programs in its terminals) by its id and its signature, and a build with the
# released id but another signature would make it forget the released app's answer each time.
set -eu
cd "$(dirname "$0")/../../.."
binary=${1:-target/release/localix-code}
out=${2:-target/release/bundle/macos}
version=$(sed -n 's/^version = "\(.*\)"$/\1/p' apps/desktop/Cargo.toml | head -n 1)
[ -x "$binary" ] || { echo "no program at $binary: cargo build --release first" >&2; exit 1; }

app="$out/Localix Code.app"
stage="$out/.Localix Code.app.new"
mkdir -p "$out"
[ ! -e "$stage" ] || mv "$stage" "$out/.Localix Code.app.old.$$"
mkdir -p "$stage/Contents/MacOS" "$stage/Contents/Resources"
sed "s/@VERSION@/$version/g" apps/desktop/packaging/macos/Info.plist > "$stage/Contents/Info.plist"
if [ "${LOCALIX_CODE_SIGN:--}" = - ]; then
  plutil -replace CFBundleIdentifier -string io.github.rsaryev.localix-code.dev "$stage/Contents/Info.plist"
fi
plutil -lint "$stage/Contents/Info.plist" >/dev/null
cp "$binary" "$stage/Contents/MacOS/localix-code"
chmod 0755 "$stage/Contents/MacOS/localix-code"
cp apps/desktop/packaging/macos/localix-code.icns "$stage/Contents/Resources/localix-code.icns"
printf 'APPL????' > "$stage/Contents/PkgInfo"
# The one signature of the bundle covers its program and its resources, but a Mach-O file among the
# resources would not be signed as code: it has to be signed before the bundle, so it stops here.
if find "$stage/Contents/Resources" -type f -exec file {} + | grep -q 'Mach-O'; then
  echo "a Mach-O file in Contents/Resources: sign it before the bundle" >&2
  exit 1
fi
sign=${LOCALIX_CODE_SIGN:--}
sign_once() {
  if [ "$sign" = - ]; then
    codesign --force --sign - --options runtime --entitlements apps/desktop/packaging/macos/localix-code.entitlements "$stage"
  else
    codesign --force --sign "$sign" --options runtime --entitlements apps/desktop/packaging/macos/localix-code.entitlements --timestamp "$stage"
  fi
}
# Apple's timestamp server fails now and then: four tries, the wait doubling between them.
tries=0
delay=5
until sign_once; do
  tries=$((tries + 1))
  [ "$tries" -lt 4 ] || { echo "codesign failed" >&2; exit 1; }
  sleep "$delay"
  delay=$((delay * 2))
done
if [ "$sign" != - ]; then
  codesign --verify --deep --strict "$stage"
fi
# The new app replaces the old whole: what was there is moved aside, then let go.
if [ -e "$app" ]; then
  mv "$app" "$out/.Localix Code.app.old.$$"
fi
mv "$stage" "$app"
find "$out" -maxdepth 1 -name '.Localix Code.app.old.*' -exec rm -rf {} +
echo "$app"
