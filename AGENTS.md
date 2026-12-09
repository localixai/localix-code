# Working on localix-code

How every agent works in this repository. These rules hold for every change, small or large.

## Read first

- [ARCHITECTURE.md](ARCHITECTURE.md): the module map and its rules. The lints and
  `apps/desktop/tests/architecture.rs` check them.
- [CONTRIBUTING.md](CONTRIBUTING.md): build, lint and test commands, and what a change carries
  (README, CHANGELOG).
- [docs/architecture.md](docs/architecture.md), [docs/windows.md](docs/windows.md) and
  [docs/projects.md](docs/projects.md): owners, the change feed, and the window's hierarchy.
- [docs/ui.md](docs/ui.md): how the window looks, moves and reads. It applies to every change a
  person sees: native AppKit code, the strip, the side, menus, Settings and notices.

## The TypeScript workspace

Localix Code is one product in two places: this app, and Localix Code for VS Code, the extension
for VS Code and its forks. The extension and the packages it is built from are the repository's
TypeScript workspace: `packages/` (contracts, patch, view, the sans-I/O core, the React ui) and
`apps/vscode/` (the extension's host and its page), one Bun workspace at the root. Every change
under `packages/` or `apps/vscode/` follows [docs/typescript.md](docs/typescript.md), its rules
S1–S23 and its commands (`bun install`, then `bun run check` at the root), not the Rust rules of
this file. The app's own TypeScript (`apps/desktop/ui`, `apps/desktop/editor`, `site/`) keeps
its checks here and in CONTRIBUTING.md.

## The daemon, localixd

`localixd/` is the daemon every client of this repository speaks to, and a product of its own: a
Cargo workspace apart from the app's (its own `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`
and `target/`), its own guide ([localixd/AGENTS.md](localixd/AGENTS.md), rules R, P, E5, D, M, S, V,
C), checks (`localixd/scripts/check`), site, CHANGELOG, licence (MIT), npm packages and releases
(a `localixd-v<version>` tag, `.github/workflows/localixd-*.yml`). It moved here with its history
on 2026-12-06 from `localixai/localixd`, now archived. Work inside it by its guide, never this
file's; nothing in the app's code imports its crates, and nothing in it knows the app. Its SDK,
`localixd/sdk`, is a member of the root Bun workspace: the app's packages take it as
`workspace:*`, so a change to the contract and the clients that use it is one commit. A commit
touches one product: the daemon's and the app's parts of a change are two commits.

## Always

- **One mechanism, never copies.** Extend what exists: the one change feed, the one `window`
  surface and its kinds, the one shortcut table, the one token sheet (`frame.css`). Never add a
  parallel path, tool, list or stylesheet that would drift from the first.
- **Test first.** A bug gets a test that fails for the right reason. A feature gets a test written
  from what a person or an agent sees.
- **Each file opens with a `//!`** that says what it is, and holds at most 300 lines of working
  code. Split it by responsibility.
- **Comments are prose.** They say what a thing is and why, in plain words. They don't narrate the
  change that made it.
- **English only** in code, comments, docs and commits.
- **Never name outside projects** an idea was borrowed from, in code, docs or commits. Describe the
  pattern itself.
- **Every visible change follows [docs/ui.md](docs/ui.md)**, in each state it lists:
  - light and dark;
  - glass and solid (Off, Reduce Transparency);
  - windowed and full screen;
  - key and inactive;
  - Increase Contrast and Reduce Motion.
- **Behaviour changes** update `README.md` and `CHANGELOG.md` (under `## Unreleased`).
- **Commit only when asked.** Never push without being asked.

## Style: quiet, native, nothing loud

The window is a calm macOS tool, not a web app. Every control earns its place by being quiet.

- **A secondary action is an icon alone**: a line glyph in `--ink-2`, no fill, no border, no
  shadow at rest; pointed at, a grey fill (`--ov-2`) and the text colour; pressed, `--ov-3`. Its
  words are its tooltip and `aria-label`. A column's fold button and a card's hover move are the
  model.
- **A control that is only for pointing shows when its card or row is pointed at**, and takes the
  place of what it covers (a card's age); it never sits over the content.
- **The accent is for the one primary action of a place** (Accept, a dialog's default button) and
  for a menu's selected row. Never for a focus (the keyboard's ring and a field typed in are
  the text's colour, `frame.css` `--focus` and `--field-on`), a hover button, a decoration or
  a second action.
- **No round blobs, pills with text, drop shadows or brand colours** on controls. One shape: the
  token radius (`--r-1`, `--r-2`). One glyph style: the line icons the strip and board draw.
- **Words in a control are for push buttons** (Accept, Send Back, Comment) and menus, in title
  case. A menu that the button opens says so with `aria-haspopup`.
- **An empty place is one quiet line** of what would be there, no glyph, frame, picture or
  motion; only the window with no tab offers its first commands with their keys, and under them
  the marks of the agents installed, and a new chat offers what to start with under the lab's
  mark ([docs/ui.md](docs/ui.md), Words).
- **One look per kind of control**: a new button reuses an existing class (`.fold`, `.quick`,
  `.btn.plain.ico`, `.btn.go`) rather than a variant of its own.

## Laying a thing out

Most of what a person sends back is a detail of placement. Settle each of these before the first
build, not after the first screenshot.

- **Reuse before drawing.** Look for the primitive first: the tokens, `.btn` and the text field
  (`.field`) in `frame.css`, the icon button, the dialog (`dialog.rs`, `dialog.css`,
  `apps/desktop/ui/shells/dialog.tsx`), the Event Center's row, a menu's row. A page never defines its own
  copy of a shared control.
- **A page never draws a dialog, a sheet, a veil or a menu of its own.** A tab's kind asks the
  person through `kind::Tab::ask` (a title, a sentence, points, fields to type into), which is
  the window's one dialog; a menu is the system's (`m` and its entries, as the board's page
  asks). If the primitive lacks what the question needs, extend the primitive for every
  caller; do not build beside it.
- **A page's script starts from the pages' kit** (`apps/desktop/src/page/kit.ts`: `post`, `act`, `el`,
  `svgPath`, `systemMenu`, `menuUnder`, `chosen`) and its module from `page.rs` (`escaped`,
  `json`, the hash check `digest`). A helper two pages need goes into the kit; neither page
  keeps a copy.
- **A row that holds more than fits scrolls sideways** (`across` in `apps/desktop/src/page/across.js`,
  `.across` in `frame.css`): no bar of its own, an edge with more past it fades, the chosen
  one stays in view. It never wraps, narrows its items or puts the rest under a "More" menu.
- **Before writing any control's CSS or markup, search for it**: `grep` `frame.css`, the
  `apps/desktop/src/browser/*.css` sheets and the other pages for the class or the look. Say in the
  hand-back which primitive each new control reuses, and why where one was extended.
- **A thing takes the size of what it holds.** A card or a dialog has a fixed width and a
  greatest height; what is long scrolls inside it, and its title and buttons stay put. Nothing
  stretches to the window's height or width because it can.
- **Align to what is already there.** A row under a centred column is centred under it. A glyph
  lines up with the text above it, not with its own button's edge. Lefts, rights and baselines
  are shared with a neighbour, never close to one.
- **Space on the 4-point steps** the tokens use, the same gap between like things, and more
  space between groups than within one.
- **One accent, no ornament.** A glow, a wash of colour, particles, a pulsing ring or a second
  coloured element is decoration: leave it out. Colour comes from the tokens, so it follows the
  theme and the inactive window as the system's own controls do.
- **One thing asks at a time.** What announces something does not show beside another surface
  that says the same (a dialog and an Event Center row), and what comes unasked does not take the
  keyboard: a key meant for a terminal must not press a button.
- **What is under an overlay is out of reach**: it takes no click, no key and no pointer (its
  cursor must not show through), and all of it comes back as the overlay shuts.
- **Every control has every state**: at rest, pointed at, pressed, focused by the keyboard, off;
  a name for assistive tools; and Escape and Return where a person expects them.

## Seeing a change

Look at it yourself before saying it is done. A visible change that was never seen on the
screen is not finished, and the person should not be the first to see it.

- **From an agent's shell, look in a twin.** That shell may neither record the screen nor drive
  another app (System Events, assistive tools), and the person's screen is theirs:
  `apps/desktop/scripts/e2e-twin.sh [dark|light]` runs the end-to-end run below in a twin (a macOS virtual
  machine of localix-twin, whose agent has those permissions from its image), at a Retina
  1512x982, and brings the pictures back to `target/e2e`. For a state the run has no scene for,
  use the twin it keeps (`localix-code-e2e`): `twin up localix-code-e2e --wait`, the app and a project in
  with `twin put` (directories go whole, an app keeps its signature), `twin sh` to start them,
  `twin screenshot`, `twin click`, `twin key`. The twin has no agent signed in, so a chat in it
  cannot start one.
- **Capture the window.** Bring the app to the front (`open -a ~/Applications/"Localix Code.app"`),
  read the window's place from System Events, and `screencapture -x -R x,y,w,h` it to the
  scratch directory. If another app is in front, the capture shows that app: check which process
  is frontmost, and read the picture before trusting it. A `window/call` screenshot
  (`apps/desktop/scripts/api.mjs`) captures a tab's page, not the window's own parts.
- **Measure what a picture cannot settle.** `agent-desktop snapshot --app "Localix Code" -i
  --compact --include-bounds` gives each control's name, role and rectangle: use it to check
  that a thing is centred, aligned, the size meant, and named for assistive tools. Its own
  `screenshot` does not work on this machine; its `click` does.
- **Use what is there**: these two tools and the end-to-end run (`apps/desktop/scripts/e2e.sh`, which
  starts this tree's app beside the person's and pictures each scene in dark and light into
  `target/e2e`), nothing built for the occasion. No Swift scripts, no second capture harness.
  A scene a change adds is a step of that run, with its check.
- **Walk the states** the change can be in, at least dark and light, key and inactive, and
  pointed at; say plainly which of the listed states were not looked at.
- **A system prompt is the person's to answer** (a folder's access, a permission). Never press
  it; say that it is up and what each answer does.
- **A temporary switch** made to show a state (a preview of an update, a forced stage) is
  named in the hand-back while it exists and is removed before a commit.

## What the app must not assume

The app is opened by the Finder, the Dock or a login item, with almost no environment.
Each of these has already cost a round.

- **The `PATH` is the system's alone.** Whatever the app starts for the person (an agent in a
  tab, a card's worker, a helper) is looked for where their login shell looks
  (`browser::commands_path`), never on the process's own `PATH`.
- **Starting the app touches nothing of the person's unasked**: no read under Documents,
  Desktop or Downloads, and no other program run that might read there. macOS asks the person
  each time, and again after every rebuild, since a new signature is a new app to it. Read the
  app's own records and the agents' config files instead, and start a program only to repair.
- **The app has no command line.** The program takes no argument and nothing but the person
  opens it; every other party (a script, a test, an agent) only connects to the app that runs.
- **Nothing waits for a chance redraw.** What must be shown is shown when its cause happens,
  with the window in front or behind.
- **Nothing is written into an agent's settings or the person's home.** A terminal of the app
  is a plain terminal, with nothing of the app's in its environment; the Store writes into an
  agent only on the person's yes.

## A change is done when

One pass, and the person has nothing to send back for a detail that could have been seen.

1. The test written first passes, with `cargo fmt --check`, `cargo clippy --all-targets -- -D
   warnings` and `cargo test` clean.
2. What a person sees was looked at in the running app (above), measured where placement
   matters, in the states it has.
3. It was used as a person would use it: the click, the key, the wrong input, the second time.
4. `README.md`, `CHANGELOG.md` and the doc that states the rule (`docs/ui.md`,
   `docs/windows.md`, `ARCHITECTURE.md`) say what is now true.
5. Nothing temporary is left: no preview switch, no debug line, no tab or terminal opened for
   the check.
6. The hand-back says what was verified and how, what was not, and what is left uncommitted.

## Running a build on this machine

`lab-fresh code` (the workspace's `plugins/ops/bin`) does all of this, with localixd, its SDK and
llx built from their working trees first; `lab-fresh status` says what is stale. The steps:

The app is the server, in `~/Applications/Localix Code.app`. Its API is asked with
`node apps/desktop/scripts/api.mjs METHOD [PARAMS]` (`app/status`, `app/quit`, `window/call`…;
`api/describe` lists them).

1. Build and bundle: `cargo build --release && apps/desktop/scripts/bundle-macos.sh`, with
   `LOCALIX_CODE_SIGN="Developer ID Application: Rustam Saryev (64V3JT9A64)"` on this machine
   (the identity is in the login keychain). macOS keeps what the person allowed the app (their
   Documents, Photos, Music, for the programs and agents it runs) by its signature: an ad hoc one
   is new each build, so every build would ask again; a Developer ID one keeps the answer.
2. Replace the bundle whole. `ditto` it to `Localix Code.app.new`, then move that over the old one.
   Never copy over the binary.
3. Restart: run `node apps/desktop/scripts/api.mjs app/quit`, wait until the old process is gone
   (`pgrep -f "Localix Code.app/Contents/MacOS"`; an `open` sent sooner fails with error -600), then
   `env -i HOME="$HOME" USER="$USER" PATH=/usr/bin:/bin open -g -a ~/Applications/"Localix Code.app"`.
   The bare environment matters: an app opened from an agent's shell hands that session's
   variables to every terminal the person opens in it. The app takes no argument: it has no
   command line, and nothing but the person (or this step, standing in for them) opens it.
4. Check that `node apps/desktop/scripts/api.mjs app/status` names the new build. Another session
   may start an older app after the quit. If it does, open the new one again: it takes over.
