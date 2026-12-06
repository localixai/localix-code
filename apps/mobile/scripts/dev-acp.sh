#!/bin/sh
# dev-acp.sh [server id] < requests.jsonl
# Talks to the localixd of a server on the phone adb reaches, as a client does, with no app in
# between: each line of stdin is a JSON-RPC message sent to `localixd acp` run inside the server's
# Ubuntu (it goes through the server's running `localixd serve`), each line it answers is printed.
# Stdin is held open WAIT seconds (default 15) after its last line, for the answers to come.
# Needs a debug build of the app on the phone (run-as reads its files). ADB names the adb to use.
set -eu
case "${1:-}" in -h | --help) sed -n '2,7s/^# \{0,1\}//p' "$0"; exit 2 ;; esac
# Stdin first: adb shell reads it too.
cat > "${TMPDIR:-/tmp}/dev-acp.in"
adb=${ADB:-$HOME/Library/Android/sdk/platform-tools/adb}
app=ai.localix.code
data=/data/data/$app
id=${1:-$("$adb" shell run-as $app ls $data/files/s | tr -d '\r' | head -n 1)}
[ -n "$id" ] || { echo "no server on the phone, or the app is not a debug build" >&2; exit 1; }
lib=$("$adb" shell pm path $app | head -n 1 | sed 's/^package://; s#/base.apk##' | tr -d '\r')/lib/arm64
root=$data/files/s/$id/r
script=${TMPDIR:-/tmp}/dev-acp.sh
cat > "$script" <<EOF
export PROOT_LOADER=$lib/libproot-loader.so PROOT_TMP_DIR=$data/cache/proot LD_LIBRARY_PATH=$lib
mkdir -p \$PROOT_TMP_DIR
cd $data
( cat /data/local/tmp/dev-acp.in; sleep ${WAIT:-15} ) | $lib/libproot.so --kill-on-exit \
  --link2symlink --sysvipc -0 -r $root -b /dev -b /proc -b /sys -b /dev/urandom:/dev/random \
  -b /proc/self/fd:/dev/fd -b $root/tmp:/dev/shm -w /root /usr/bin/env -i HOME=/root USER=root \
  PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin LANG=C.UTF-8 TMPDIR=/tmp \
  localixd acp 2>&1
EOF
"$adb" push "${TMPDIR:-/tmp}/dev-acp.in" /data/local/tmp/dev-acp.in >/dev/null 2>&1
"$adb" push "$script" /data/local/tmp/dev-acp.sh >/dev/null 2>&1
"$adb" shell chmod 644 /data/local/tmp/dev-acp.in /data/local/tmp/dev-acp.sh
"$adb" shell run-as $app sh /data/local/tmp/dev-acp.sh
"$adb" shell rm -f /data/local/tmp/dev-acp.in /data/local/tmp/dev-acp.sh
