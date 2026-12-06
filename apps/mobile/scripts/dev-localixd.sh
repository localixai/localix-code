#!/bin/sh
# dev-localixd.sh [localixd checkout]
# Puts a localixd built from a checkout (default ../localixd beside this repository) into every
# server of the phone adb reaches, to try a change to the daemon without a release. Builds it as
# localixd's release does (cargo-zigbuild, static aarch64 musl), swaps it in for each server's
# usr/local/bin/localixd and ends the running serve, so the server's Start runs the new one.
# Needs: a debug build of the app on the phone (run-as reads its files), the phone on adb (USB, or
# Wireless debugging), zig (ZIG_DIR, default ~/.local/zig-aarch64-macos-0.17.0) and cargo-zigbuild.
# A build whose version is lower than the app's pin is replaced by the servers' update: turn off
# "Update servers automatically" in Settings → Updates while trying one. ADB names the adb to use.
set -eu
case "${1:-}" in -h | --help) sed -n '2,11s/^# \{0,1\}//p' "$0"; exit 2 ;; esac
here=$(cd "$(dirname "$0")/../../.." && pwd)
src=$(cd "${1:-$here/../localixd}" && pwd)
adb=${ADB:-$HOME/Library/Android/sdk/platform-tools/adb}
zig=${ZIG_DIR:-$HOME/.local/zig-aarch64-macos-0.17.0}
app=ai.localix.code
target=aarch64-unknown-linux-musl

(cd "$src" && PATH="$zig:$PATH" cargo zigbuild --release --locked -p localixd --target "$target")
bin=$src/target/$target/release/localixd
"$adb" push "$bin" /data/local/tmp/localixd.dev >/dev/null
"$adb" shell chmod 644 /data/local/tmp/localixd.dev

# Each server's system, swapped by a rename so a running serve keeps its file until it ends.
servers=$("$adb" shell run-as $app sh -c "'ls -d /data/data/$app/files/s/*/r 2>/dev/null'" | tr -d '\r')
[ -n "$servers" ] || { echo "no server on the phone, or the app is not a debug build" >&2; exit 1; }
for root in $servers; do
  "$adb" shell run-as $app sh -c "'cp /data/local/tmp/localixd.dev $root/usr/local/bin/localixd.dev \
    && chmod 755 $root/usr/local/bin/localixd.dev \
    && mv $root/usr/local/bin/localixd.dev $root/usr/local/bin/localixd'"
  echo "localixd in $root"
done
"$adb" shell rm -f /data/local/tmp/localixd.dev

# The serves end; each server then reads as stopped with its last line, and Start runs the new one.
pids=$("$adb" shell run-as $app ps -A -o PID,ARGS | tr -d '\r' | awk '/localixd serve/ && !/awk/ { print $1 }')
for pid in $pids; do "$adb" shell run-as $app kill "$pid" || true; done
echo "built $("$adb" shell run-as $app sh -c "'$(echo "$servers" | head -n 1)/usr/local/bin/localixd --version'" 2>/dev/null | tr -d '\r' || echo localixd); press Start on the server"
