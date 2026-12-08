#!/bin/bash
# The end-to-end run (apps/desktop/scripts/e2e.sh) in a twin, a macOS virtual machine, instead of at your
# Mac: what an agent's shell cannot do (record the screen, drive another app through System
# Events and assistive tools) the twin's agent may, and your Mac stays yours while it runs.
#   apps/desktop/scripts/e2e-twin.sh [--update] [dark|light]
# It takes the same arguments as e2e.sh, builds this tree's app unless `E2E_APP` names one,
# puts it in the twin with the demo project, the Store's index from your app and
# `agent-desktop` when you have it and this tree's localixd, runs e2e.sh there at a Retina 1512x982, and brings the
# pictures back to target/e2e (with `--update`, the README's to assets/ as well).
# It needs `twin` (localix-twin) on the PATH and its ready image: `TWIN_IMAGE`, `tahoe` unless
# set (`twin image list`; one is made by `twin image prepare`). The twin, `TWIN` or
# `localix-code-e2e`, is made once and kept, stopped after each run, so the next one starts in
# seconds; `twin rm localix-code-e2e` drops it. `TWIN_KEEP=1` leaves it running after the run, to
# look at what failed there (the run's scratch, its app.log among it, is /private/tmp/localix-code-e2e).
set -euo pipefail
cd "$(dirname "$0")/../../.."

image=${TWIN_IMAGE:-tahoe}
name=${TWIN:-localix-code-e2e}
update=false
for arg in "$@"; do [ "$arg" != --update ] || update=true; done
command -v twin >/dev/null || { echo "e2e-twin: twin is not on the PATH (localix-twin)" >&2; exit 2; }

app=${E2E_APP:-$PWD/target/release/bundle/macos/Localix Code.app}
if [ -z "${E2E_APP:-}" ]; then
  cargo build --release --quiet
  apps/desktop/scripts/bundle-macos.sh >/dev/null
fi
[ -d "$app" ] || { echo "e2e-twin: no app at $app" >&2; exit 2; }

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
# macOS's "what's new" tip comes as a notification on a fresh system and would sit in a picture:
# its service is kept from running again (the one already shown is answered once by hand).
# shellcheck disable=SC2016 # $(id -u) is the twin's user, expanded in the twin.
twin sh "$name" -- 'launchctl disable gui/$(id -u)/com.apple.tipsd; launchctl bootout gui/$(id -u)/com.apple.tipsd 2>/dev/null; true' >/dev/null
# After every boot macOS posts "App Background Activity: twin can run in the background" at the
# top right, and the alert stays until closed: it sat over every picture of a run. Its service is
# turned off for the next sessions and the alerts on the screen are closed through their own
# Close action (the twin's agent may drive System Events), as localix-twin does before recording.
# shellcheck disable=SC2016 # $(id -u) is the twin's user, expanded in the twin.
twin sh "$name" -- 'launchctl disable gui/$(id -u)/com.apple.backgroundtaskmanagement.agent; true' >/dev/null
close=$(mktemp -t close-alerts)
cat >"$close" <<'APPLESCRIPT'
on sweep(e)
	set n to 0
	tell application "System Events"
		try
			if subrole of e is "AXNotificationCenterAlert" then
				repeat with a in (actions of e)
					if name of a contains "Close" then
						perform a
						return 1
					end if
				end repeat
			end if
		end try
		try
			repeat with c in (UI elements of e)
				set n to n + (my sweep(c))
			end repeat
		end try
	end tell
	return n
end sweep
tell application "System Events" to set ws to windows of process "NotificationCenter"
set n to 0
repeat with w in ws
	set n to n + (my sweep(w))
end repeat
return n
APPLESCRIPT
twin put "$name" "$close" /tmp/close-alerts.applescript >/dev/null
rm -f "$close"
twin sh "$name" -- 'osascript /tmp/close-alerts.applescript' >/dev/null || true

# The tree as e2e.sh reads it: the script, its client of the app's API, the demo project, and
# assets/ for --update.
guest=/Users/twin/localix-code
twin sh "$name" -- "rm -rf $guest && mkdir -p $guest/apps/desktop/scripts $guest/assets $guest/target/e2e" >/dev/null
twin put "$name" apps/desktop/scripts/e2e.sh "$guest/apps/desktop/scripts/e2e.sh" >/dev/null
twin put "$name" apps/desktop/scripts/api.mjs "$guest/apps/desktop/scripts/api.mjs" >/dev/null
twin put "$name" apps/desktop/e2e "$guest/apps/desktop/e2e" >/dev/null
twin put "$name" "$app" "$guest/Localix Code.app" >/dev/null
mine="$HOME/.local/share/localix-code"
if [ -f "$mine/catalog.sqlite" ]; then
  twin sh "$name" -- 'mkdir -p ~/.local/share/localix-code' >/dev/null
  twin put "$name" "$mine/catalog.sqlite" /Users/twin/.local/share/localix-code/catalog.sqlite >/dev/null
  [ ! -d "$mine/catalog" ] || twin put "$name" "$mine/catalog" /Users/twin/.local/share/localix-code/catalog >/dev/null
fi
# The chat's daemon is this tree's localixd (`E2E_LOCALIXD` names another), built when it is not,
# so a change to the daemon is seen with the app's; on the guest's PATH, where the app looks.
daemon=${E2E_LOCALIXD:-$PWD/localixd/target/release/localixd}
if [ -z "${E2E_LOCALIXD:-}" ]; then
  (cd localixd && cargo build --release --quiet -p localixd)
fi
[ -x "$daemon" ] || { echo "e2e-twin: no localixd at $daemon" >&2; exit 2; }
twin put "$name" "$daemon" /tmp/localixd >/dev/null
twin sh "$name" --sudo -- 'install -m 755 /tmp/localixd /usr/local/bin/localixd' >/dev/null
if desktop=$(command -v agent-desktop); then
  twin put "$name" "$(readlink -f "$desktop")" /tmp/agent-desktop >/dev/null
  twin sh "$name" --sudo -- 'install -m 755 /tmp/agent-desktop /usr/local/bin/agent-desktop' >/dev/null
fi

status=0
twin sh "$name" --timeout 1200000 --env "E2E_APP=$guest/Localix Code.app,E2E_LOCALIXD=/usr/local/bin/localixd" -- \
  "cd $guest && bash apps/desktop/scripts/e2e.sh $*" || status=$?

mkdir -p target
rm -rf target/e2e
twin get "$name" "$guest/target/e2e" target/e2e >/dev/null
if $update; then
  twin get "$name" "$guest/assets" target/e2e-assets >/dev/null
  cp target/e2e-assets/*.png assets/ 2>/dev/null || true
  rm -rf target/e2e-assets
fi
echo "e2e-twin: pictures in target/e2e"
exit "$status"
