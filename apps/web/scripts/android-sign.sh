#!/bin/sh
# android-sign.sh
# Signs a release build of the Android app with the lab's one Android key and checks what it made.
# Gradle leaves a release unsigned (`gen/android/app/build.gradle.kts`), so the key is only ever
# beside this script and the SDK's own tools, never beside a dependency's build step.
#
#   android-sign.sh <keystore.p12> <unsigned.apk|bundle.aab> <out>
#
# The keystore's password comes from ANDROID_KEYSTORE_PASSWORD. An APK is what a person downloads
# from the lab: it must carry the right to install its own updates. An AAB is Google Play's: it must
# not. Both must be this app's release for 64-bit ARM, not debuggable, signed by the one certificate
# below: Android installs an update only over the same key, so another key is never let through.
# Of an APK it prints the version code, alone. Needs ANDROID_HOME (build-tools) and a JDK.
set -eu
[ $# = 3 ] || { sed -n '3,14p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
keystore=$1 from=$2 out=$3
: "${ANDROID_KEYSTORE_PASSWORD:?is the password of the keystore}"
export ANDROID_KEYSTORE_PASSWORD

alias=localix-code
certificate=25f2d99de055299057374d19f9ed75392a5ecd62a705212ba2190bcc00ff9559
install=android.permission.REQUEST_INSTALL_PACKAGES

fail() { echo "android-sign: $*" >&2; exit 1; }
sdk=${ANDROID_HOME:-$HOME/Library/Android/sdk}
tools=$(find "$sdk/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)
[ -x "$tools/apksigner" ] || fail "no build-tools in $sdk"
[ -z "${JAVA_HOME:-}" ] || PATH=$JAVA_HOME/bin:$PATH

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
rm -f "$out"

# What an APK's manifest says is read as aapt2 prints it. An AAB keeps its manifest in another form,
# which aapt2 does not read, so its strings are looked for in it as they lie.
case $from in
  *.apk)
    "$tools/zipalign" -c -P 16 4 "$from" || fail "$from is not aligned for 16 KB pages"
    "$tools/apksigner" sign --ks "$keystore" --ks-key-alias "$alias" \
      --ks-pass env:ANDROID_KEYSTORE_PASSWORD --out "$out" "$from"
    rm -f "$out.idsig"
    "$tools/apksigner" verify --print-certs "$out" > "$work/certs"
    grep -q "SHA-256 digest: $certificate\$" "$work/certs" || fail "$out is signed by another key"
    [ "$(grep -c 'certificate SHA-256 digest' "$work/certs")" = 1 ] || fail "$out has two signers"
    "$tools/aapt2" dump badging "$out" > "$work/said"
    grep -q "^package: name='ai.localix.code' " "$work/said" || fail "$out is another app"
    grep -q '^application-debuggable' "$work/said" && fail "$out is a debug build"
    grep -q "$install" "$work/said" || fail "$out could not install its own updates: a Play build?"
    grep -q "^native-code: 'arm64-v8a'\$" "$work/said" || fail "$out is not for 64-bit ARM alone"
    sed -n "s/^package:.* versionCode='\([0-9]*\)'.*/\1/p" "$work/said"
    ;;
  *.aab)
    unzip -p "$from" base/manifest/AndroidManifest.xml > "$work/manifest"
    grep -aq 'ai\.localix\.code' "$work/manifest" || fail "$from is another app"
    grep -aq "$install" "$work/manifest" &&
      fail "$from asks to install apps: build it with LOCALIX_CODE_CHANNEL=play"
    unzip -l "$from" | grep -q 'base/lib/arm64-v8a/' || fail "$from has no 64-bit ARM library"
    jarsigner -sigalg SHA256withRSA -digestalg SHA-256 -keystore "$keystore" \
      -storepass:env ANDROID_KEYSTORE_PASSWORD -signedjar "$out" "$from" "$alias" > "$work/signed" ||
      { cat "$work/signed" >&2; fail "jarsigner refused $from"; }
    keytool -printcert -jarfile "$out" | tr -d ': \t' | tr 'A-F' 'a-f' > "$work/certs"
    grep -q "$certificate\$" "$work/certs" || fail "$out is signed by another key"
    ;;
  *) fail "$from is neither an APK nor an AAB" ;;
esac
