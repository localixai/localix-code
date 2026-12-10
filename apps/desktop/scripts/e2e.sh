#!/bin/bash
# The app end to end, as a person and an agent use it: this tree is built and its app started
# beside yours, on a demo project, driven through the `window` tool and the keyboard, and each
# step is checked by what the tool reports, what is written to the project and what the window
# offers to assistive tools. Each scene is also pictured, in dark and in light: the window with
# the desktop around it, as it is on the screen. Run it at a Mac before a release and after a
# change a person sees; it ends with the number of checks that failed, and fails if any did.
#   apps/desktop/scripts/e2e.sh [--update] [dark|light]
# The pictures are written to target/e2e; `--update` also copies the README's one (the project's
# files, the file an agent just edited and its chat at work, in dark: what is shown of the app is
# dark only) to assets/, to be looked at and committed. The chat talks to localixd (on PATH, as the app finds it) in a home of the run's
# own, whose one agent is a stand-in that plays a written turn (apps/desktop/e2e/agent, node needed):
# no model is asked, and the chat's pictures are the same each run.
# The app it starts is apart from yours, which keeps running: it has its own socket, data and
# settings in a scratch folder (LOCALIX_CODE_RUNTIME, LOCALIX_CODE_DATA, XDG_CONFIG_HOME), and
# nothing of yours is taken. While it runs
# the other apps are hidden, yours among them, so that only the desktop is behind the window
# and around it, and are shown again after: leave the Mac alone for the two minutes it takes.
# macOS asks once whether the terminal may control System Events and record the screen. The
# session's agent is `claude`, when the login shell finds it; without it the session is a
# shell. What the window offers to assistive tools is read with `agent-desktop`, and skipped
# without it. `E2E_APP` names an app already built, to run that instead of building.
set -euo pipefail
cd "$(dirname "$0")/../../.."
app=${E2E_APP:-$PWD/target/release/bundle/macos/Localix Code.app}
program="$app/Contents/MacOS/localix-code"
# The app's API, which every call of the run goes through (apps/desktop/scripts/api.mjs).
api_script=$PWD/apps/desktop/scripts/api.mjs
node_bin=$(command -v node) || { echo "e2e: node is needed" >&2; exit 1; }
out=$PWD/target/e2e
update=0
if [ "${1:-}" = --update ]; then update=1; shift; fi
if [ "$update" = 1 ] && [ "${1:-dark}" != dark ]; then
  echo "e2e: --update takes the README's picture from the dark scenes; run it without light" >&2
  exit 2
fi
# The window's place and size on the screen, in points, and how much of the desktop around it a
# picture takes.
x=166 y=112 width=1180 height=740 margin=56
failed=0
if [ -z "${E2E_APP:-}" ]; then
  cargo build --release --quiet
  apps/desktop/scripts/bundle-macos.sh >/dev/null
fi
[ -x "$program" ] || { echo "there is no app at $app" >&2; exit 1; }
mkdir -p "$out"

# One place each run, so an agent asked once whether it trusts the demo project is not asked again.
work=/private/tmp/localix-code-e2e
rm -rf "$work"
mkdir -p "$work"
demo="$work/acme-shop"
touch "$work/others"
# Where the app under test keeps its socket, its data and its settings: it and each command
# sent to it are given these, and nothing else of this shell's.
# `E2E_LOCALIXD` names the chat's localixd (the tree's own, in a twin), so no other copy found or
# installed stands in for it.
apart=(env -i HOME="$HOME" USER="$USER" PATH=/usr/bin:/bin "LOCALIX_CODE_RUNTIME=$work/run"
  "LOCALIX_CODE_DATA=$work/data" "XDG_CONFIG_HOME=$work/config" "LOCALIXD_HOME=$work/localixd"
  ${E2E_LOCALIXD:+"LOCALIX_CODE_LOCALIXD=$E2E_LOCALIXD"})
# The chat's localixd keeps its home here, and its one agent is a stand-in that plays a written
# turn (apps/desktop/e2e/agent): the chat's pictures cost nothing and are the same each run.
apps/desktop/e2e/agent/home.sh "$work/localixd"
pid=""

# One method of the app under test's API, its answer's text printed.
api() {
  "${apart[@]}" "$node_bin" "$api_script" "$@"
}

quit_app() {
  api app/quit >/dev/null 2>&1 || true
  [ -z "$pid" ] || for _ in $(seq 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
  pid=""
}
cleanup() {
  quit_app
  # The chat's localixd, started by the app under test in its own home, stops with the run.
  [ ! -f "$work/localixd/daemon.pid" ] || kill "$(cat "$work/localixd/daemon.pid")" 2>/dev/null || true
  while IFS= read -r name; do
    osascript -e "tell application \"System Events\" to set visible of process \"$name\" to true" >/dev/null 2>&1 || true
  done < <(sort -u "$work/others")
  rm -rf "$work"
}
trap cleanup EXIT

# The demo project: a small shop front with one commit, so the tree, the editor and the page
# have something of their own to show.
project() {
  mkdir -p "$demo/src"
  cp -R apps/desktop/e2e/project/. "$demo/"
  git -C "$demo" init -q
  git -C "$demo" add -A
  git -C "$demo" -c user.name=Ada -c user.email=ada@example.com commit -q -m "A shop front with a cart"
}

# The app started apart from the person's, in `theme`, its window where the pictures want it
# and the side showing the project's files.
# The app under test opened in the background: a second app beside the person's, the bundle's
# own program run here with its places (LaunchServices would hand the person's running app the
# request instead). It takes no argument: however it is started, it is the app.
serve() {
  "${apart[@]}" "$program" > "$work/app.log" 2>&1 &
  for _ in $(seq 20); do api app/status >/dev/null 2>&1 && break; sleep 0.5; done
  pid=$(api app/status | sed -n 's/.*(pid \([0-9]*\)).*/\1/p' | head -1)
}

# The app under test asked to open again, as its Dock icon and `open -a` ask it: the system's
# reopen event, sent to its process.
reopen() {
  osascript -l JavaScript - "$pid" >/dev/null <<'JXA'
ObjC.import("Foundation");
function run(argv) {
  const to = $.NSAppleEventDescriptor.descriptorWithProcessIdentifier(parseInt(argv[0], 10));
  // 'aevt' 'rapp': reopen application.
  const event = $.NSAppleEventDescriptor.appleEventWithEventClassEventIDTargetDescriptorReturnIDTransactionID(0x61657674, 0x72617070, to, -1, 0);
  event.sendEventWithOptionsTimeoutError(1, 5, null);
}
JXA
  sleep 3
}

start() {
  quit_app
  # Each theme starts as a first run. localixd keeps the pages' flags (the welcome seen), so it
  # is stopped and forgets them; the app under test starts it again.
  local daemon
  daemon=$(cat "$work/localixd/daemon.pid" 2>/dev/null || true)
  if [ -n "$daemon" ] && kill "$daemon" 2>/dev/null; then
    for _ in $(seq 50); do kill -0 "$daemon" 2>/dev/null || break; sleep 0.1; done
  fi
  [ ! -f "$work/localixd/daemon.db" ] ||
    sqlite3 "$work/localixd/daemon.db" "delete from prefs where key like 'page.%'"
  rm -rf "$work/run" "$work/data" "$work/config" "$demo/.localix"
  mkdir -p "$work/run" "$work/data" "$work/config/localix-code"
  chmod 700 "$work/run"
  printf '{"theme":"%s"}\n' "$1" > "$work/config/localix-code/settings.json"
  printf '{"deck":{"x":%s,"y":%s,"width":%s,"height":%s},"side":true,"side_width":248,"files":true}\n' "$x" "$y" "$width" "$height" > "$work/data/window.json"
  serve
  goto "$demo"
  sleep 2
}

# The window on the project at folder `$1`, asked of the app over its socket.
goto() {
  api window/present "{\"project\":\"$1\",\"cwd\":\"$1\",\"go\":true}" >/dev/null
}

# A control in sight pressed by its name, as assistive tools press it (`$2`: its role); one in a
# tab behind is not one a person can press. Whether one was found and pressed.
press_named() {
  command -v agent-desktop >/dev/null || return 1
  local ref
  ref=$(agent-desktop find --app "Localix Code" --name "$1" ${2:+--role "$2"} --state offscreen=false 2>/dev/null |
    grep -o '"ref_id":"@[^"]*"' | head -1 | cut -d'"' -f4)
  [ -n "$ref" ] && agent-desktop click "$ref" >/dev/null 2>&1
}

# A control pressed by its name as assistive tools press it, in sight or not (a row's control
# that shows only when the row is pointed at).
press_any() {
  command -v agent-desktop >/dev/null || return 1
  local ref
  ref=$(agent-desktop find --app "Localix Code" --name "$1" 2>/dev/null |
    grep -o '"ref_id":"@[^"]*"' | head -1 | cut -d'"' -f4)
  [ -n "$ref" ] && agent-desktop click "$ref" >/dev/null 2>&1
}

# The control named `$1` clicked by the pointer at its middle, as a person clicks it: for what a
# press of assistive tools does not reach. With `move` as `$2`, the pointer only comes to it;
# with `right`, it is clicked with the secondary button, for the control's menu. A role as `$3`
# takes the element of that role named exactly `$1` (a tree's row is a group of its name).
point_click() {
  command -v agent-desktop >/dev/null || return 1
  local box ref
  if [ -n "${3:-}" ]; then
    # The element of that role named exactly so, by the rectangle find gives: a row that is no
    # control has no ref to ask.
    box=$(agent-desktop find --app "Localix Code" --name "$1" --role "$3" --exact \
      --state offscreen=false 2>/dev/null | grep -o '"bounds":{[^}]*}' | head -1)
  else
    ref=$(agent-desktop find --app "Localix Code" --name "$1" --state offscreen=false 2>/dev/null |
      grep -o '"ref_id":"@[^"]*"' | head -1 | cut -d'"' -f4)
    [ -n "$ref" ] || return 1
    box=$(agent-desktop get "$ref" --property bounds 2>/dev/null | grep -o '"value":{[^}]*}')
  fi
  local x y w h
  x=$(grep -oE '"x":[0-9.]+' <<<"$box" | cut -d: -f2)
  y=$(grep -oE '"y":[0-9.]+' <<<"$box" | cut -d: -f2)
  w=$(grep -oE '"width":[0-9.]+' <<<"$box" | cut -d: -f2)
  h=$(grep -oE '"height":[0-9.]+' <<<"$box" | cut -d: -f2)
  [ -n "$x" ] && [ -n "$y" ] && [ -n "$w" ] && [ -n "$h" ] || return 1
  local kinds='$.kCGEventLeftMouseDown, $.kCGEventLeftMouseUp' button=0
  [ "${2:-}" != move ] || kinds='$.kCGEventMouseMoved'
  [ "${2:-}" != right ] || { kinds='$.kCGEventRightMouseDown, $.kCGEventRightMouseUp'; button=1; }
  osascript -l JavaScript -e "ObjC.import('CoreGraphics'); const at = {x: $x + $w / 2, y: $y + $h / 2};
    for (const kind of [$kinds])
      \$.CGEventPost(\$.kCGHIDEventTap, \$.CGEventCreateMouseEvent(null, kind, at, $button))" >/dev/null
}

# The width in points of the control named exactly `$1`, as assistive tools measure it; 0 when
# none is in sight.
width_of() {
  local ref
  ref=$(agent-desktop find --app "Localix Code" --name "$1" --exact --state offscreen=false 2>/dev/null |
    grep -o '"ref_id":"@[^"]*"' | head -1 | cut -d'"' -f4)
  [ -n "$ref" ] || { echo 0; return; }
  agent-desktop get "$ref" --property bounds 2>/dev/null | grep -oE '"width":[0-9]+' | head -1 | cut -d: -f2
}

# AppleScript lines told to the app under test, as System Events knows it: by its process, since
# the person's app has the same name.
tell_app() {
  osascript -e "tell application \"System Events\" to tell (first process whose unix id is $pid)" "$@" -e "end tell"
}

# One call of the window tool on the demo project, its report printed; `as NAME` first makes it
# that agent's. A call that opens something sends a bare environment, as a terminal the person
# opens has.
call() {
  local who=''
  if [ "$1" = as ]; then who=",\"agent\":\"$2\""; shift 2; fi
  local env
  env=$(printf '{"HOME":"%s","USER":"%s","PATH":"/usr/bin:/bin"}' "$HOME" "$USER")
  api window/call "{\"project\":\"$demo\",\"cwd\":\"$demo\",\"env\":$env$who,\"args\":$1}" 2>&1 || true
}

# What a call answers once it holds WORDS, asked again for up to five seconds: the window
# settles a move after the call that asked for it returns. A state that never comes still fails
# the check that reads it.
settled() {
  local words=$1 said
  for _ in $(seq 20); do
    said=$(call "$2")
    grep -qF -- "$words" <<<"$said" && break
    sleep 0.25
  done
  printf '%s\n' "$said"
}

# A check: `has WHAT TEXT WORDS` passes when TEXT holds WORDS, and says what it read when not.
has() {
  if grep -qF -- "$3" <<<"$2"; then
    echo "  ok      $theme: $1"
  else
    failed=$((failed + 1))
    echo "  FAILED  $theme: $1: no \"$3\" in:"
    head -6 <<<"$2" | sed 's/^/            /'
  fi
}

# The changes chip's whole name in `$1`, what the window offers: its count, and the lines added
# and taken away, which change as Git reads the project again.
changes_chip() {
  grep -oE '"[0-9]+ changed files?[^"]*: show them in Git"' <<<"$1" | head -1 | tr -d '"' || true
}

# A check that the changes chip over a chat's field and the status bar count the same files in
# `$2`, what the window offers.
one_count() {
  local chip bar
  chip=$(changes_chip "$2" | grep -oE '^[0-9]+' || true)
  bar=$(grep -oE '[0-9]+ changed files?: show them in Git Diff' <<<"$2" | head -1 | grep -oE '^[0-9]+' || true)
  has "$1" "chip ${chip:-none}" "chip ${bar:-missing}"
}

# What the window offers to assistive tools, names and roles, one control a line.
# What the window shows named `$1`, as assistive tools find it: the welcome's titles and marks.
welcome_title() {
  agent-desktop find --app "Localix Code" --name "$1" 2>/dev/null || true
}

offered() {
  agent-desktop snapshot --app "Localix Code" --compact 2>/dev/null | tee "$out/offered.json" || true
}

# A key pressed in the window, as the person presses it, by its place on the keyboard (43 is the
# comma, 13 the W), so the layout in use does not change which key it is: `press 43 command`.
press() {
  tell_app -e "set frontmost to true" >/dev/null
  local held=""
  [ -z "${2:-}" ] || held=" using {$2 down}"
  osascript -e "tell application \"System Events\" to key code $1$held" >/dev/null
  sleep 1
}

# Only the desktop behind the window and around it: every other app that shows is hidden, and
# its name kept so that it is shown again at the end. Before each picture, since an app used
# meanwhile comes back.
alone() {
  osascript >> "$work/others" <<APPLESCRIPT
tell application "System Events"
  set others to {}
  repeat with other in (get name of every process whose visible is true and unix id is not $pid)
    set visible of (every process whose name is (other as text) and unix id is not $pid) to false
    set end of others to other as text
  end repeat
  set AppleScript's text item delimiters to linefeed
  return others as text
end tell
APPLESCRIPT
}

# The window as it is on the screen, glass, shadow and a margin of the desktop around it, written
# to target/e2e/NAME-THEME.png. The pointer is put in a corner of the
# screen first, so nothing is pointed at.
shot() {
  local file="$out/$1-$theme.png" size
  alone
  # The window is put back where the picture is taken, were it moved since it opened, and the
  # pointer in a corner of the screen, so nothing is pointed at.
  tell_app -e "set frontmost to true" -e "set position of window 1 to {$x, $y}" \
    -e "set size of window 1 to {$width, $height}" >/dev/null
  osascript -l JavaScript -e 'ObjC.import("CoreGraphics"); $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, {x: 2, y: 400}, 0))' >/dev/null
  sleep 1.5
  screencapture -x -R "$((x - margin)),$((y - margin)),$((width + 2 * margin)),$((height + 2 * margin))" "$file"
  # The picture as taken is kept beside it, for what shows it larger (the site's link preview).
  cp "$file" "$out/$1-$theme-full.png"
  # Twice the width the README shows it at: sharp on a dense screen, and a third of the file.
  sips --resampleWidth 1720 "$file" >/dev/null
  size=$(stat -f %z "$file")
  has "the picture of $1 is of something ($file)" "$([ "$size" -gt 200000 ] && echo drawn)" drawn
}

scenes() {
  theme=$1
  local said agent shown path
  start "$theme"
  has "the app runs apart from the person's" "$(api app/status)" "pid $pid"
  # The first window welcomes the person over all it holds, once: what the app does, then every
  # place Localix Code is in, this one marked, shown once localixd said it was never seen. Start
  # leaves it for the window, and localixd keeps it as seen (`page.welcome-seen.desktop`).
  for _ in $(seq 30); do
    welcome_title "Welcome to Localix Code" | grep -q '"total_matches":[1-9]' && break
    sleep 0.5
  done
  has "the first window welcomes the person" "$(welcome_title "Welcome to Localix Code")" '"name":"Welcome to Localix Code"'
  shot welcome
  press_named Next button || true
  sleep 1
  has "its second step shows every place" "$(welcome_title "Localix Code, wherever you work")" '"name":"Localix Code, wherever you work"'
  # The mark's apostrophe is a typographic one, written by its bytes for the system's bash 3.2.
  local marked
  marked=$(printf 'You\342\200\231re here')
  has "the app is the place marked" "$(welcome_title "$marked")" "\"name\":\"$marked\""
  shot welcome-everywhere
  press_named Start button || true
  sleep 1
  has "Start leaves the welcome for the window" "$(welcome_title "Localix Code, wherever you work")" '"total_matches":0'
  has "localixd keeps the welcome as seen" "$(sqlite3 "$work/localixd/daemon.db" "select value from prefs where key = 'page.welcome-seen.desktop'" 2>&1)" true
  has "a project opened anew has no tabs" "$(call '{"action":"list"}')" "No tabs"
  shot empty

  # The board: cards added, one taken by an agent, one handed in for the person's review.
  said=$(call '{"action":"open","kind":"board"}')
  has "the board opens as a tab" "$said" "b1"
  # shellcheck disable=SC2016
  said=$(call '{"action":"interact","tab":"b1","op":"add","cards":[
    {"title":"Cart button on every product","note":"Adds one; the header counts them."},
    {"title":"Free delivery from $30","note":"total() adds $4 under it; a test says so."},
    {"title":"Subscription: pause and cancel","note":"Both from the account page."},
    {"title":"Dark theme for the shop","note":"Follows the system."},
    {"title":"Gift cards","note":"An idea: not work yet."}]}')
  has "five cards are added" "$said" "c5"
  call as delivery '{"action":"interact","tab":"b1","op":"take","card":"c2"}' >/dev/null
  said=$(call as delivery '{"action":"interact","tab":"b1","op":"review","card":"c2","note":"total() and its test are in src/cart.ts."}')
  has "an agent hands a card in" "$said" "Review"
  said=$(call as cart-button '{"action":"interact","tab":"b1","op":"take","card":"c1"}')
  has "another agent takes a card" "$said" "c1"
  said=$(call as cart-button '{"action":"interact","tab":"b1","op":"take","card":"c3"}')
  has "an agent with a card in Doing is not given a second" "$said" "c1"
  has "the board is written to the project" "$(cat "$demo/.localix/board.json" 2>&1)" "Free delivery from"

  # The session: an agent in a terminal and a file as its documents; a page opens in Chrome.
  if agent=$(/bin/zsh -lic 'command -v claude' 2>/dev/null | tail -1) && [ -x "$agent" ]; then
    call "{\"action\":\"open\",\"kind\":\"terminal\",\"command\":\"$agent\",\"yield_ms\":8000}" >/dev/null
    # Its question about the folder, the first time, is answered yes; then what a person would
    # ask it is typed and left unsent, so the run costs nothing and is the same each time.
    call '{"action":"interact","tab":"t1","keys":["Down","Enter"],"yield_ms":6000}' >/dev/null
    said=$(call '{"action":"interact","tab":"t1","input":"add a cart button to every product, then show me the page","yield_ms":1000}')
    has "the terminal shows what was typed to the agent" "$said" "add a cart button"
  else
    call '{"action":"open","kind":"terminal"}' >/dev/null
    # shellcheck disable=SC2016
    said=$(call '{"action":"interact","tab":"t1","input":"echo desk-$((6 * 7))\n","yield_ms":1000}')
    has "the terminal runs what was typed" "$said" "desk-42"
  fi
  said=$(call '{"action":"open","kind":"file","path":"src/cart.ts"}')
  has "a file of the project opens in an editor" "$said" "f1"
  has "the editor holds the file's text" "$(call '{"action":"interact","tab":"f1"}')" "export function total"
  # Pages open in the person's Chrome, through Localix Code for Chrome and localixd. Where it
  # is connected the page opens there and is closed again; where not (a twin has no Chrome), the
  # agent is told what to install and to tell the person, and the chats offer it over their
  # composers from then on in the run (the window has no bar of offers).
  said=$(call "{\"action\":\"open\",\"kind\":\"browser\",\"url\":\"$demo/index.html\"}")
  chrome_offered=''
  if grep -qF "Acme Shop" <<<"$said"; then
    has "a page of the project opens in Chrome" "$said" "Acme Shop"
    call '{"action":"close","tab":"w1"}' >/dev/null
  else
    has "a page with Chrome not reached says so" "$said" "Chrome"
    if grep -qF "code.localix.ai/chrome" <<<"$said"; then
      has "the agent is told to tell the person" "$said" "Tell the person."
      chrome_offered=1
    fi
  fi
  said=$(call '{"action":"list"}')
  has "the project's tabs are listed" "$said" "t1 (terminal)"
  sleep 1
  shot window
  if [ -n "$chrome_offered" ] && command -v agent-desktop >/dev/null; then
    has "the window itself shows no offer bar" "$(offered | grep -c 'Install Localix Code for Chrome' || true)" "0"
  fi
  if command -v agent-desktop >/dev/null; then
    said=$(offered)
    has "the side names the project's files" "$said" "index.html"
    # The status bar follows the project's Git from the first, the side's Git view never opened.
    has "the status bar names the branch with the Git view unopened" "$said" "Branch master"
  fi
  # What is made in the project's folder shows in the tree while it is in sight.
  echo "Notes for the shop." > "$demo/NOTES.md"
  sleep 2
  if command -v agent-desktop >/dev/null; then
    has "a file made on disk shows in the tree" "$(offered)" "NOTES.md"
    # A folder of the tree opens as a project of its own from its menu, as Open Folder… would,
    # and the window goes to it; then back to the demo project.
    # The pointer's right button, as a person opens it: the tree's menu answers the page's
    # own event, which an assistive tool's "show menu" does not send.
    point_click "src" right group || true
    sleep 1
    local open_as
    open_as=$(agent-desktop find --app "Localix Code" --surface menu --name "Open as Project" 2>/dev/null |
      grep -o '"ref_id":"@[^"]*"' | head -1 | cut -d'"' -f4 || true)
    has "a folder's menu offers Open as Project" "${open_as:+offered}" "offered"
    tell_app -e "set frontmost to true" >/dev/null 2>&1 || true
    screencapture -x -R "$x,$y,$width,$height" "$out/tree-menu-$theme.png" 2>/dev/null || true
    if [ -n "$open_as" ]; then agent-desktop click "$open_as" >/dev/null 2>&1; else press 53; fi
    sleep 2
    has "Open as Project shows the folder's own files" "$(offered)" "cart.test.ts"
    shot folder-project
    goto "$demo"
    sleep 1
    # The side shows one view at a time: its sessions (Search Sessions, its key), each row named
    # for assistive tools with what it holds, name the board.
    press 0 'shift down, command'
    press 53
    sleep 1
    has "the side names the board" "$(offered)" "Board of cards"
  fi
  rm "$demo/NOTES.md"

  # Git: what changed in the project shows in the side's Git view, staged apart from the rest.
  # shellcheck disable=SC2016
  printf '\n// Delivery is free from $30.\nexport const freeFrom = 30\n' >> "$demo/src/cart.ts"
  printf '# Ideas\n\nGift cards, a wish list.\n' > "$demo/IDEAS.md"
  sed -i '' 's/product.kind === kind/product.kind === kind \&\& !product.hidden/' "$demo/src/products.ts"
  git -C "$demo" add src/cart.ts
  sleep 1
  if press_named Git tab || press_named Git; then
    sleep 2
    has "the Git view lists what changed" "$(offered)" "Staged Changes"
  fi
  shot git
  # Back to the side's sessions, which the steps after name.
  press 0 'shift down, command'
  press 53

  call '{"action":"interact","tab":"b1","op":"show"}' >/dev/null
  shot board

  # Settings, as the person opens them with the keyboard: a tab, shut as any tab is.
  press 43 command
  sleep 1
  has "Settings open on the key" "$(offered | grep -o '"name":"Settings","ref_id":"[^"]*","role":"radiobutton"' || true)" "radiobutton"
  shot settings
  press 13 command
  sleep 1
  if command -v agent-desktop >/dev/null; then
    said=$(offered)
    has "the key that shuts a tab shuts Settings" "$(grep -c '"name":"Settings","ref_id":"[^"]*","role":"radiobutton"' <<<"$said" || true)" "0"
  fi
  # The bar's localixd opens where localixd is managed, the chat's localixd panel; Escape shuts it.
  local bar chats
  bar=$(offered | grep -o '"name":"localixd[^"]*: Manage localixd"' | head -1 | cut -d'"' -f4)
  chats=$(call '{"action":"list"}' | grep -o '^c[0-9]* (chat)' || true)
  if [ -n "$bar" ] && press_named "$bar"; then
    sleep 3
    has "the bar's localixd shows the chat's localixd panel" \
      "$(agent-desktop find --app "Localix Code" --name "Commit Message Rules" --state offscreen=false 2>/dev/null || true)" '"name":"Commit Message Rules"'
    shot chat-localixd
    press 53
    sleep 1
    # With no chat in the session the bar opened one: it goes, so the scenes after start as before.
    local made
    for made in $(call '{"action":"list"}' | grep -o '^c[0-9]* (chat)' | cut -d' ' -f1); do
      grep -q "^$made " <<<"$chats" || call "{\"action\":\"close\",\"tab\":\"$made\"}" >/dev/null
    done
  fi

  # A tab closed is gone from the list, and the others stay.
  local spare
  spare=$(call '{"action":"open","kind":"terminal"}' | grep -o 't[0-9][0-9]*' | head -1)
  call "{\"action\":\"close\",\"tab\":\"$spare\"}" >/dev/null
  said=$(call '{"action":"list"}')
  has "the other tabs stay when one is closed" "$said" "f1 (file)"
  has "the closed tab is gone from the list" "$(grep -c "^$spare " <<<"$said" || true)" "0"

  # The editor: what an agent outside the window opens goes into the session its first pane
  # started. An agent whose first pane is a shell has its file there, and the file closes with
  # that last terminal, since the session has no chat. Files opened with no session of their own
  # in sight are one tab of them, a row over the editor, the first in sight.
  local term doc
  term=$(call as styler '{"action":"open","kind":"terminal"}' | grep -o 't[0-9][0-9]*' | head -1)
  doc=$(call as styler '{"action":"open","kind":"file","path":"styles.css"}' | grep -o 'f[0-9][0-9]*' | head -1)
  call '{"action":"close","tab":"t1"}' >/dev/null
  has "an agent's file joins its shell's session" "$(call as styler '{"action":"list"}')" "$doc (file) in tab"
  call as styler "{\"action\":\"close\",\"tab\":\"$term\"}" >/dev/null
  sleep 1
  has "a session closing closes its documents" "$(call as styler '{"action":"list"}' | grep -c "^$doc " || true)" "0"
  said=$(call '{"action":"open","kind":"file","path":"src/cart.ts"}')
  shown=$(grep -o 'f[0-9][0-9]*' <<<"$said" | head -1)
  for path in src/cart.test.ts src/products.ts src/checkout.ts; do
    call "{\"action\":\"open\",\"kind\":\"file\",\"path\":\"$path\"}" >/dev/null
  done
  call "{\"action\":\"show\",\"tab\":\"$shown\"}" >/dev/null
  said=$(settled "$shown (file) [shown]" '{"action":"list"}')
  has "files opened with no session stay open together" "$said" "src/checkout.ts"
  # The list names each file's tab too ("f2 (file) [shown] in tab 3: src/cart.ts").
  has "the file asked for is the one in sight" "$(grep -F ': src/cart.ts' <<<"$said")" "$shown (file) [shown]"
  sleep 1
  shot editor
  # A Markdown file opens drawn as a document, its text one button away; the tool still reads
  # the text itself.
  said=$(call '{"action":"open","kind":"file","path":"README.md"}')
  doc=$(grep -o 'f[0-9][0-9]*' <<<"$said" | head -1)
  sleep 1
  # Read into a variable first: inside a quoted `$( )` the system's bash 3.2 takes the call's
  # braces and comma for a brace expansion, and hands the call over in two pieces.
  said=$(call "{\"action\":\"interact\",\"tab\":\"$doc\"}")
  has "a Markdown file's tab holds its text" "$said" "# Acme Shop"
  if command -v agent-desktop >/dev/null; then
    said=$(offered)
    has "a Markdown file opens as a document" "$said" "Acme Shop"
    has "its text is one button away" "$said" "Edit text"
  fi
  shot document
  call "{\"action\":\"close\",\"tab\":\"$doc\"}" >/dev/null

  # A new work session is its chat alone; a terminal asked in it takes the centre, the chat
  # beside it on the right. A shell next to a chat has a shared tab line, but no empty toolbar
  # below it.
  press 45 'option down, command'
  sleep 1
  said=$(call '{"action":"list"}')
  has "the new work session starts its chat alone" "$(grep -c '(chat) \[shown\]' <<<"$said" || true)" "1"
  # The welcome was the window's (the scenes' start): a new chat shows none of its own.
  has "a new chat shows no welcome" "$(welcome_title "Welcome to Localix Code")" '"total_matches":0'
  press 17 'option down, command'
  sleep 1
  said=$(call '{"action":"list"}')
  local shell
  shell=$(sed -n 's/^[^ ]* (chat).*, \(t[0-9][0-9]*\) on its left:.*/\1/p' <<<"$said" | head -1)
  has "a terminal asked in it joins it" "$shell" "t"
  has "the chat opens to the right of the shell" "$(grep '(chat)' <<<"$said" || true)" "$shell on its left"
  press 40 'shift down, command'
  has "Open Chat reuses the pane" "$(call '{"action":"list"}' | grep -c '(chat)' || true)" "1"
  shot shell-with-chat
  # The sidebar becomes a rail before it can squeeze the chat.
  tell_app -e 'set size of window 1 to {600, 400}' >/dev/null
  sleep 1
  has "a narrow window keeps the conversation in view" "$(call '{"action":"list"}')" "$shell on its left"
  has "a narrow window collapses the sidebar's search" "$(offered | grep -c '\"name\":\"Search sessions\"' || true)" "0"
  tell_app -e "set size of window 1 to {$width, $height}" >/dev/null
  sleep 1
  has "widening restores the sidebar without a toggle" "$(offered)" '"name":"Search sessions"'
  press 0 'shift down, command'
  has "the sidebar exposes Search Sessions" "$(offered)" '"name":"Search sessions"'

  # The chat at work: the session's shell closed, a file of the project beside its chat, and a
  # turn asked of the stand-in agent, which edits the file and its test as an agent would.
  call "{\"action\":\"close\",\"tab\":\"$shell\"}" >/dev/null
  git -C "$demo" checkout -q HEAD -- src/cart.ts src/cart.test.ts
  said=$(call '{"action":"open","kind":"file","path":"src/cart.ts"}')
  has "a file opens beside the chat" "$said" "f"
  press 40 'shift down, command'
  ask "Add a promo code: SAVE10 takes 10% off the goods. Test it."
  # Until its agent's session has started, the new chat says so in one quiet line in its middle.
  has "a new chat says it is starting" \
    "$(agent-desktop find --app "Localix Code" --name "Starting the chat" 2>/dev/null || true)" "Starting the chat"
  shot starting
  for _ in $(seq 30); do grep -q 'SAVE10' "$demo/src/cart.test.ts" 2>/dev/null && break; sleep 0.5; done
  sleep 3
  has "the chat's agent edits the file" "$(cat "$demo/src/cart.ts")" "CODES"
  # The agent was given the window's tools with its session, and its first call reached them:
  # what is open in its session, the chat itself among it.
  has "the chat's agent reaches the window's tools" "$(cat "$work/localixd/window.log" 2>/dev/null)" "[this chat]"
  has "the chat's agent edits the test" "$(cat "$demo/src/cart.test.ts")" "SAVE10 takes 10% off"
  # The README's picture: the project's files on the left, the file the agent edited in the
  # centre, its chat on the right with the turn done. What an earlier scene left open in the
  # session (the board) goes first: only the chat and the files stay.
  for tab in $(call '{"action":"list"}' | grep -oE '(^|[[:space:]])[a-z][0-9]+ \([a-z]+\)' |
    grep -vE '\((chat|file)\)' | grep -oE '[a-z][0-9]+'); do
    call "{\"action\":\"close\",\"tab\":\"$tab\"}" >/dev/null
  done
  press_named Files tab || press_named Files || true
  sleep 1
  has "the agent's file is in sight beside its chat" "$(call '{"action":"list"}')" "on its right: src/cart.ts"
  shot code
  # The chat alone: the session's file closed, its conversation fills the window.
  for tab in $(call '{"action":"list"}' | sed -n 's/^\(f[0-9][0-9]*\) (file).*/\1/p'); do
    call "{\"action\":\"close\",\"tab\":\"$tab\"}" >/dev/null
  done
  sleep 1
  shot chat
  # The agents a chat runs, and an agent of your own added by its command: the model picker's
  # Add Agent.
  press_named "Sonnet" || true
  sleep 1
  # Starred models are kept by localixd, the same in every client: the picker has Favourites, a
  # model starred there lists in it.
  has "the model picker has Favourites" "$(offered)" "Favourites"
  # A row's star shows when the row is pointed at: pressed as assistive tools press it, in or
  # out of sight.
  press_any "Add to favourites" || true
  sleep 1
  has "a model starred shows its star" "$(offered)" "Remove from favourites"
  press_named "Favourites" radiobutton || true
  sleep 1
  has "Favourites lists the model starred" "$(offered)" "Remove from favourites"
  tell_app -e "set frontmost to true" >/dev/null 2>&1 || true
  screencapture -x -R "$x,$y,$width,$height" "$out/favourites-$theme.png" 2>/dev/null || true
  press_any "Remove from favourites" || true
  sleep 1
  # The picker shut and opened again, as the person comes back to it.
  press 53
  press_named "Sonnet" || true
  sleep 1
  press_named "Add Agent" radiobutton || true
  sleep 1
  has "Add Agent offers an agent of your own by its command" "$(offered)" "Add by command"
  shot agents
  press 53
  sleep 1
  # A turn's tools open in place under their line, by the pointer as a person opens them.
  point_click "Edited 2 files" || true
  sleep 1
  has "a turn's tools open in place" \
    "$(agent-desktop find --app "Localix Code" --name "Edited 2 files" --state offscreen=false 2>/dev/null || true)" '"expanded"'
  shot tools
  point_click "Edited 2 files" || true
  # The usage ring: clicked, the usage of the agents.
  point_click "context used" || point_click "Usage" || true
  sleep 1
  has "the usage ring opens the usage" "$(offered)" "Close usage"
  shot usage
  press_named "Close usage" || true
  # Pointed at, the ring shows its card of the session's usage.
  sleep 1
  point_click "context used" move || point_click "Usage" move || true
  sleep 1
  has "pointing at the usage ring shows its card" \
    "$(agent-desktop find --app "Localix Code" --role dialog --name "Usage" 2>/dev/null || true)" '"Usage"'
  tell_app -e "set frontmost to true" >/dev/null 2>&1 || true
  screencapture -x -R "$x,$y,$width,$height" "$out/usage-card-$theme.png" 2>/dev/null || true
  # A chat opened again from the history stands at its end: its last turn in sight, nothing to
  # jump to.
  press_named "New Chat" || true
  sleep 1
  press_named "Chat History" || true
  sleep 1
  has "the history lists the chat" "$(offered)" "Untitled chat"
  shot history
  point_click "Untitled chat" || true
  sleep 2
  has "a chat opened again shows its last turn" \
    "$(agent-desktop find --app "Localix Code" --name "Review all" --state offscreen=false 2>/dev/null || true)" '"Review all'
  has "a chat opened again stands at its end" "jumps $(offered | grep -c 'Jump to latest' || true)" "jumps 0"
  has "a chat opened again is not welcomed again" "$(welcome_title "Welcome to Localix Code")" '"total_matches":0'
  shot reopened
  if command -v agent-desktop >/dev/null; then
    # One count of the files uncommitted, as the picture shows them: the chip's and the status
    # bar's.
    local said
    said=$(offered)
    one_count "the chip and the status bar count the same files" "$said"
    # The turn's changes in a tab of the window: Review all opens one Changes tab, each file
    # under its path; the chat stays beside it.
    press_named "Review all" button || true
    sleep 1
    said=$(call '{"action":"list"}')
    has "Review all opens the turn's changes in a tab" "$said" "(changes)"
    has "the changes tab shows each file under its path" "$(offered)" "src/cart.test.ts"
    shot changes
    for tab in $(call '{"action":"list"}' | sed -n 's/^\(d[0-9][0-9]*\) (changes).*/\1/p'); do
      call "{\"action\":\"close\",\"tab\":\"$tab\"}" >/dev/null
    done
    sleep 1
    # Undo in the turn's changes puts the first file the agent changed back, through localixd,
    # and leaves the other as the agent wrote it.
    press_named Undo button || true
    for _ in $(seq 20); do git -C "$demo" diff --quiet -- src/cart.ts && break; sleep 0.5; done
    same() { git -C "$demo" diff --quiet -- "$1" && echo as-committed || echo changed; }
    has "Undo in the chat puts the agent's file back" "$(same src/cart.ts)" "as-committed"
    has "the file not undone keeps the agent's change" "$(same src/cart.test.ts)" "changed"
    # The Git chips over the composer: the branch opens the window's menu of branches over it,
    # the change left opens the side's Git. The chip and the status bar each hear of the file put
    # back on their own, so they are read until they agree, for as long as the file was waited for.
    local chip bar
    for _ in $(seq 20); do
      said=$(offered)
      chip=$(changes_chip "$said" | grep -oE '^[0-9]+' || true)
      bar=$(grep -oE '[0-9]+ changed files?: show them in Git Diff' <<<"$said" | head -1 | grep -oE '^[0-9]+' || true)
      [ -n "$chip" ] && [ "$chip" = "$bar" ] && break
      sleep 0.5
    done
    has "the chips over the composer name the branch" "$said" "Branch master"
    one_count "the chip and the status bar agree after Undo" "$said"
    # A button that opens a menu is a pop-up button (a combobox) to the system.
    press_named ": switch branches" || true
    sleep 1
    has "the branch chip opens the menu of branches" \
      "$(agent-desktop find --app "Localix Code" --surface menu --name "New Branch" 2>/dev/null || true)" "New Branch"
    press 53
    # By its whole name as it is now: the status bar's says "show them in Git Diff".
    local chip
    chip=$(changes_chip "$(offered)")
    press_named "${chip:-no changes chip}" button || true
    sleep 1
    has "the changes chip shows the side's Git" "$(offered)" "Commit message"
    # A branch longer than the side is wide: the Git view's branch row scrolls sideways, the
    # name whole at its own width, never cut; then the window at its least, the status bar and
    # the composer's rows whole too.
    local long=feature/narrow-sidebar-scrolls-sideways
    git -C "$demo" checkout -q -b "$long"
    sleep 2
    has "the Git view names a long branch whole" "$(offered)" "\"name\":\"$long\""
    has "the branch keeps its width in a narrow side" "$(( $(width_of "$long") > 248 ))" "1"
    shot git-long-branch
    tell_app -e "set frontmost to true" -e "set size of window 1 to {372, $height}" >/dev/null
    sleep 1.5
    has "the narrowest window still names the branch whole" "$(offered)" "Branch $long"
    screencapture -x -R "$x,$y,372,$height" "$out/narrowest-$theme.png" 2>/dev/null || true
    tell_app -e "set size of window 1 to {$width, $height}" >/dev/null
    git -C "$demo" checkout -q master
    git -C "$demo" branch -q -D "$long"
    sleep 1
    # A card of the board run in a chat: In a Chat in its Run menu opens a new chat beside the
    # board, whose first message gives the card to the chat's agent as its worker.
    local board chats
    board=$(call '{"action":"open","kind":"board"}' | grep -oE '(^|[^a-z])b[0-9]+' | grep -oE 'b[0-9]+' | head -1 || true)
    call "{\"action\":\"interact\",\"tab\":\"${board:-b1}\",\"op\":\"move\",\"card\":\"c4\",\"to\":\"todo\"}" >/dev/null
    sleep 1
    # Opened in a work session, the board shows that session's cards alone: all of them, as a
    # person turns its filter off with the pointer (a switch in a page takes no press from
    # assistive tools). Then In a Chat from the card's menu, Run With.
    # The page's controls reach assistive tools a moment after it shows.
    local switch
    for _ in $(seq 10); do
      switch=$(agent-desktop find --app "Localix Code" --name "This Session Only" 2>/dev/null || true)
      if grep -q '"total_matches":0' <<<"$switch"; then sleep 1; continue; fi
      grep -q '"checked"' <<<"$switch" || break
      point_click "This Session Only" || true
      sleep 1
    done
    chats=$(call '{"action":"list"}' | grep -c '(chat)' || true)
    local card item
    card=$(agent-desktop find --app "Localix Code" --name "c4: " 2>/dev/null |
      grep -o '"ref_id":"@[^"]*"' | head -1 | cut -d'"' -f4 || true)
    [ -z "$card" ] || agent-desktop right-click "$card" >/dev/null 2>&1 || true
    sleep 1
    item=$(agent-desktop find --app "Localix Code" --surface menu --name "In a Chat" 2>/dev/null |
      grep -o '"ref_id":"@[^"]*"' | head -1 | cut -d'"' -f4 || true)
    [ -z "$item" ] || agent-desktop click "$item" >/dev/null 2>&1
    for _ in $(seq 20); do grep -q 'chat-c4' "$demo/.localix/board.json" 2>/dev/null && break; sleep 0.5; done
    has "a card run in a chat is its chat's worker's" "$(cat "$demo/.localix/board.json" 2>&1)" '"chat-c4"'
    has "a card run in a chat opens a chat of its own" \
      "$(call '{"action":"list"}' | grep -c '(chat)' || true)" "$((chats + 1))"
    # The chat's agent was given the card as its first message.
    for _ in $(seq 20); do grep -q 'prompt: Work card c4' "$work/localixd/window.log" 2>/dev/null && break; sleep 0.5; done
    has "the new chat sends the card's first message" \
      "$(grep 'prompt: ' "$work/localixd/window.log" 2>&1 || true)" "prompt: Work card c4"
    shot board-chat
    # The card open on the board is what the project's chats offer by themselves, as an open
    # file is: opened, the chat beside it offers its chip.
    card=$(agent-desktop find --app "Localix Code" --name "c4: " 2>/dev/null |
      grep -o '"ref_id":"@[^"]*"' | head -1 | cut -d'"' -f4 || true)
    [ -z "$card" ] || agent-desktop click "$card" >/dev/null 2>&1 || true
    # The chip comes when the board's change reaches the chat: read until it does, ten seconds.
    local offered=
    for _ in $(seq 20); do
      offered=$(agent-desktop find --app "Localix Code" --name "Leave out Dark theme for the shop" 2>/dev/null || true)
      grep -q '"Leave out Dark theme for the shop' <<<"$offered" && break
      sleep 0.5
    done
    has "the chat offers the card open on the board" "$offered" \
      '"Leave out Dark theme for the shop'
    shot board-card-offered
    # Create (+) offers the board among what it opens.
    press_named "Create" || true
    sleep 1
    has "Create offers the board" \
      "$(agent-desktop find --app "Localix Code" --surface menu --name "Board" 2>/dev/null || true)" '"Board'
    agent-desktop press escape >/dev/null 2>&1 || true
  fi
}

# A line asked in the chat, as a person types it: pasted, so the keyboard's layout does not
# change it, and sent. The clipboard is the person's again after.
ask() {
  local kept
  kept=$(pbpaste 2>/dev/null || true)
  printf '%s' "$1" | pbcopy
  press 9 command
  press 36
  printf '%s' "$kept" | pbcopy
}

project
for theme in ${1:-dark light}; do scenes "$theme"; done
# The window comes back when the app is asked again, whatever was open last: a project whose
# folder was deleted since must not leave the person with no window.
reopening() {
  theme=reopen
  start dark
  mkdir -p "$work/gone"
  goto "$work/gone"
  sleep 1
  quit_app
  rm -rf "$work/gone"
  serve
  has "opened again, the app opens its window, though the project used last is gone" "$(api app/status)" "window: open"
  reopen
  has "asked again from its icon, the window stays" "$(api app/status)" "window: open"
}
reopening

if [ "$update" = 1 ]; then
  cp "$out/code-dark.png" assets/window-dark.png
fi
if [ "$failed" = 0 ]; then
  echo "e2e: every check passed; the pictures are in $out"
else
  echo "e2e: $failed failed" >&2
  exit 1
fi
