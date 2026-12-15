#!/bin/bash
# Localix Code for VS Code in a twin, a macOS virtual machine: this tree's extension and localixd
# in a real VS Code on the run's demo project (e2e/project.json, written out here), the chat's
# agent the stand-in that plays a written turn (e2e/agent), so the editor can be looked at and
# driven without touching your Mac.
#   apps/vscode/extension/scripts/e2e-twin.sh
# It builds the .vsix and localixd unless `E2E_VSIX` and `E2E_LOCALIXD` name them, puts them in the
# twin with your VS Code (`E2E_VSCODE`, /Applications/Visual Studio Code.app unless set), makes
# the demo a repository on a branch with changes and a remote whose address holds a password,
# opens it in VS Code, and checks that the extension's log says no error and that the password
# is nowhere in the daemon's or VS Code's files. A picture of the window goes to
# target/e2e/vscode.png.
# It needs `twin` (localix-twin, 0.2.0 or later) on the PATH and its ready image: `TWIN_IMAGE`,
# `tahoe` unless set. The twin, `TWIN` or `localix-vscode-e2e`, is made once and kept, stopped
# after the run; `TWIN_KEEP=1` leaves it running with VS Code open, to drive it (`twin click`,
# `twin type`, `twin screenshot`); `twin rm localix-vscode-e2e` drops it.
set -euo pipefail
cd "$(dirname "$0")/../../../.."

image=${TWIN_IMAGE:-tahoe}
name=${TWIN:-localix-vscode-e2e}
vscode=${E2E_VSCODE:-/Applications/Visual Studio Code.app}
command -v twin >/dev/null || { echo "e2e-twin: twin is not on the PATH (localix-twin)" >&2; exit 2; }
[ -d "$vscode" ] || { echo "e2e-twin: no VS Code at $vscode (E2E_VSCODE)" >&2; exit 2; }

mkdir -p target/e2e
vsix=${E2E_VSIX:-$PWD/target/e2e/localix-code.vsix}
if [ -z "${E2E_VSIX:-}" ]; then
  (cd apps/vscode/extension && bun run package --out "$vsix") >target/e2e/vscode-package.log 2>&1 ||
    { tail -20 target/e2e/vscode-package.log >&2; echo "e2e-twin: the extension did not build" >&2; exit 1; }
fi
daemon=${E2E_LOCALIXD:-$PWD/localixd/target/release/localixd}
[ -n "${E2E_LOCALIXD:-}" ] || (cd localixd && cargo build --release --quiet -p localixd)
[ -f "$vsix" ] || { echo "e2e-twin: no extension at $vsix" >&2; exit 2; }
[ -x "$daemon" ] || { echo "e2e-twin: no localixd at $daemon" >&2; exit 2; }

if ! twin show "$name" >/dev/null 2>&1; then
  twin create "$name" --from "$image" >/dev/null
fi
twin up "$name" --wait --timeout 180000 >/dev/null
[ -n "${TWIN_KEEP:-}" ] || trap 'twin down "$name" >/dev/null 2>&1 || true' EXIT
if ! twin sh "$name" -- true >/dev/null 2>&1; then
  echo "e2e-twin: $name does not answer; is $image a ready image? (twin image prepare)" >&2
  exit 2
fi
twin sh "$name" -- 'twin guest display --set 1512x982' >/dev/null

guest=/tmp/vsc
twin sh "$name" -- "pkill -x Code; rm -rf $guest; mkdir -p $guest" >/dev/null || true
if ! twin sh "$name" -- 'test -d "/Applications/Visual Studio Code.app"' >/dev/null 2>&1; then
  twin put "$name" "$vscode" "/Applications/Visual Studio Code.app" >/dev/null
fi
twin put "$name" "$vsix" "$guest/localix-code.vsix" >/dev/null
twin put "$name" "$daemon" "$guest/localixd" >/dev/null
# The demo project is kept as data (each file's path and text); it is written out here first.
e2e=apps/vscode/extension/e2e
project=target/e2e/project
rm -rf "$project"
python3 -I - "$e2e/project.json" "$project" <<'PY'
import json, os, sys
source, out = sys.argv[1:3]
for path, text in json.load(open(source))['files'].items():
    file = os.path.join(out, path)
    os.makedirs(os.path.dirname(file), exist_ok=True)
    open(file, 'w').write(text)
PY
twin put "$name" "$project" "$guest/project" >/dev/null
twin put "$name" "$e2e/agent" "$guest/agent" >/dev/null
twin put "$name" assets/phone-dark.png "$guest/shot.png" >/dev/null
twin put "$name" apps/vscode/extension/scripts/e2e-guest.sh "$guest/e2e-guest.sh" >/dev/null
twin sh "$name" --timeout 300000 -- "bash $guest/e2e-guest.sh $guest" >/dev/null

# VS Code started as a person would, the daemon it starts kept in the run's own home.
twin sh "$name" -- "open -na '/Applications/Visual Studio Code.app' --env LOCALIXD_HOME=$guest/home \
  --args --user-data-dir $guest/user --extensions-dir $guest/ext $guest/acme-shop" >/dev/null
log=''
for _ in $(seq 60); do
  log=$(twin sh "$name" -- "find $guest/user/logs -name 'Localix Code.log' 2>/dev/null | head -1" || true)
  [ -n "$log" ] && twin sh "$name" -- "test -s '$log'" >/dev/null 2>&1 && break
  sleep 1
done
[ -n "$log" ] || { echo "e2e-twin: the extension wrote no log: did it start?" >&2; exit 1; }
twin wait "$name" --idle 3000 --timeout 60000 >/dev/null 2>&1 || true
twin screenshot "$name" -o target/e2e/vscode.png --max 1568 >/dev/null

status=0
errors=$(twin sh "$name" -- "grep -i '\[error\]' '$log' || true")
if [ -n "$errors" ]; then
  echo "e2e-twin: the extension logged errors:" >&2
  echo "$errors" >&2
  status=1
fi
leaked=$(twin sh "$name" -- "grep -rIl 's3cret-token' $guest/home $guest/user 2>/dev/null || true")
leaked_db=$(twin sh "$name" -- "for f in $guest/home/*.db; do [ -f \"\$f\" ] && strings \"\$f\" | grep -l s3cret-token >/dev/null && echo \"\$f\"; done; true")
if [ -n "$leaked$leaked_db" ]; then
  echo "e2e-twin: the remote's password is in: $leaked $leaked_db" >&2
  status=1
fi
echo "e2e-twin: VS Code is up on the demo; the picture is target/e2e/vscode.png"
[ -z "${TWIN_KEEP:-}" ] || echo "e2e-twin: $name stays up (TWIN_KEEP); twin down $name when done"
exit "$status"
