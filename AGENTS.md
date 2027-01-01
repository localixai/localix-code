# Working on localix-code

How every agent works in this repository. These rules hold for every change, small or large.

## The product

Localix Code is one product: one page and one shell, with each platform a strategy inside them.

- **The page**: `apps/web`, built from the shared packages (`packages/`: contracts, patch, view,
  the sans-I/O core, the runtime, the React ui and its kit). The same page runs in a browser and
  in the shell. A thing a person sees is written once, in `packages/ui`, and every place has it.
- **The shell**: `apps/web/src-tauri`, one Tauri shell for the desktop (macOS now, Windows and
  Linux later) and the phone (Android now, iOS later). What a platform does natively (the Mac's
  glass, window frame, menus, its own localixd; the phone's haptics, Back, notices, servers of its
  own) is a
  strategy of the shell (`src/platform/<system>.rs`, one trait) and of the page's host
  (`apps/web/src/host/platform/`: a capability the platform has, absent where it has none).
  Nothing in the ui asks which system it is on.
- **The extensions** are hosts of the same packages, apart from `apps/web`: Localix Code for VS
  Code (`apps/vscode`), for Chrome (`apps/chrome`), for Obsidian (`apps/obsidian`) and for Figma (`apps/figma`).
- **The former apps** (the native macOS app and the phone app) are not in this tree. They are in
  git history and on the branch `archive/old-apps` (on this machine the worktree
  `.worktrees/archive`) for reference: a thing ported from them is taken from there into the
  product, never built beside it. A comment's `apps/desktop/…` or `apps/mobile/…` points there.

## Read first

- [CONTRIBUTING.md](CONTRIBUTING.md): the commands, and what a change carries (README, CHANGELOG).
- [docs/client-architecture.md](docs/client-architecture.md): the packages' layers and owners, and
  how the hosts take them.
- [docs/typescript.md](docs/typescript.md): the rules S1–S24 of every change under `packages/`
  and `apps/`, and its checks (`bun install`, then `bun run check` at the root).
- [docs/ui.md](docs/ui.md): how every part a person sees looks, moves and reads.
- [docs/windows.md](docs/windows.md) and [docs/projects.md](docs/projects.md): the window's
  hierarchy, and what a project holds.

## The daemon, localixd

`localixd/` is the daemon every client of this repository speaks to, and a product of its own: a
Cargo workspace of its own (its own `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml` and
`target/`), its own guide ([localixd/AGENTS.md](localixd/AGENTS.md), rules R, P, E5, D, M, S, V,
C), checks (`localixd/scripts/check`), site, CHANGELOG, licence (MIT), npm packages and releases
(a `localixd-v<version>` tag, `.github/workflows/localixd-*.yml`). It moved here with its history
on 2026-12-06 from `localixai/localixd`, now archived. Work inside it by its guide, never this
file's; nothing in the product imports its crates, and nothing in it knows the product. Its SDK,
`localixd/sdk`, is a member of the root Bun workspace: the packages take it as `workspace:*`, so a
change to the contract and the clients that use it is one commit. A commit touches one product:
the daemon's and the app's parts of a change are two commits.

## The server, server/

`server/` is Localix Code's server, one binary `code-server` with two contexts. The relay joins a
person's machines (`localixd`) to their other devices over WebSockets and passes only ciphertext,
keeps each account's trust log, and admits by the account service's access tokens; its wire is
[server/docs/RELAY.md](server/docs/RELAY.md). The session service signs a browser in and holds the
account's tokens for the page, asking the relay in the same process
([server/docs/SESSION.md](server/docs/SESSION.md)). It is a Cargo workspace of its own (its own
`Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml` at the daemon's toolchain, `target/`), with its
own guide ([server/AGENTS.md](server/AGENTS.md): each context's layers domain → application →
wire → http, the binary over both, rules R and the migrations' M), checks (`server/scripts/check`,
`--all` adding the acceptance cases on both stores) and hooks. Its data lives in Code's own
Postgres database, `code`: the relay's in schema `relay` (role `code_app`), the sessions in schema
`session` (role `code_session`), both migrated by `code-server migrate` as `code_owner`. Work
inside it by its guide. localixd's link tests and the browser's rig (`bun run test:relay`) run
against the relay's crates in process, by path from `localixd/Cargo.toml`, so a change to the
relay is followed by the daemon's tests and the rig (CONTRIBUTING.md, "Releasing": the checks are
run by hand, CI only releases); nothing in the product imports it. Its image
(`ghcr.io/localixai/localix-code-server`) and the Web's (`apps/web/Dockerfile`) are released to
GHCR by a `server-v<version>` tag (`.github/workflows/server-release.yml`), for code.localix.ai;
the workspace's local stand (`lab-local`) runs it at `http://localhost:8787` (the relay at
`/relay`, the session service at `/code/auth`), built from this tree.

## Always

- **One mechanism, never copies.** Extend what exists: the one token sheet
  (`packages/ui-kit/src/styles/tokens.css`), the one shortcut table
  (`packages/ui/src/workspace/key-table.ts`), one owner per control (`one-owner.test.ts`). Never
  add a parallel path, tool, list or stylesheet that would drift from the first, and never a
  copy of a thing for one platform.
- **Test first.** A bug gets a test that fails for the right reason. A feature gets a test written
  from what a person or an agent sees.
- **Each file opens with its header** (`/** */` in TypeScript, `//!` in Rust) that says what it
  is, and holds at most 300 lines of working code. Split it by responsibility.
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

The window is a calm tool, not a web page. Every control earns its place by being quiet.

- **A secondary action is an icon alone** (`IconButton`): a line glyph in the soft ink, no fill,
  no border, no shadow at rest; pointed at, a veil (`--lx-veil-2`) and the text colour; pressed,
  a deeper one. Its words are its tooltip and `aria-label`. A column's fold button is the model.
- **A control that is only for pointing shows when its card or row is pointed at**, and takes the
  place of what it covers (a card's age); it never sits over the content.
- **The accent is for the one primary action of a place** (Accept, a dialog's default button) and
  for a menu's selected row. Never for a focus (the keyboard's ring and a field typed in are the
  text's colour, `--lx-focus`), a hover button, a decoration or a second action.
- **No round blobs, pills with text, drop shadows or brand colours** on controls. One shape: the
  token radius (`--lx-radius-*`). One glyph style: the ui's line icons.
- **Words in a control are for push buttons** (Accept, Send Back, Comment) and menus, in title
  case. A menu that the button opens says so with `aria-haspopup`.
- **An empty place is one quiet line** of what would be there, no glyph, frame, picture or
  motion; only the window with no tab offers its first commands with their keys, and a new chat
  offers what to start with under the lab's mark (in a phone's window the mark alone)
  ([docs/ui.md](docs/ui.md), Words).
- **One look per kind of control**: a new button is the ui's `Button` in one of its looks (quiet,
  ink, danger) or an `IconButton`, never a variant of its own.

## Laying a thing out

Most of what a person sends back is a detail of placement. Settle each of these before the first
build, not after the first screenshot.

- **Reuse before drawing.** Look for the primitive first: the kit's tokens, the ui's controls
  (`packages/ui/src/controls/`: button, switch, dialog, menu), the settings section and its rows
  (`SettingsSection` of `packages/ui-kit`, `controls/setting-rows.tsx`), the Event Center's row, a
  menu's row. A screen never defines its own copy of a shared control.
- **A screen never draws a dialog, a sheet, a veil or a menu of its own.** It asks through the
  ui's one dialog and opens the ui's one menu. If the primitive lacks what the question needs,
  extend the primitive for every caller; do not build beside it.
- **A row that holds more than fits scrolls sideways**: no bar of its own, an edge with more past
  it fades, the chosen one stays in view. It never wraps, narrows its items or puts the rest under
  a "More" menu.
- **Before writing any control's CSS or markup, search for it** in `packages/ui/src/styles`, the
  kit's sheets and `packages/ui/src/controls`. Say in the hand-back which primitive each new
  control reuses, and why where one was extended.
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

- **The page with its test machines**: `bun run preview` in `apps/web` (http://127.0.0.1:5310)
  shows the product as it is in the tree, with a hot reload; drive it with Playwright and take
  its pictures at 2x, dark and light, each state and each control up close.
- **The product as a person has it**: `lab-local` (the workspace's `plugins/ops/bin`) runs the
  platform, the page and a machine from the tree; `lab-fresh code` builds and installs the Mac
  app. The person's screen is theirs: an agent's shell may neither record it nor drive another
  app, so the Mac app and the phone app are looked at in a twin (`notes/seeing-on-screen.md` of
  the workspace).
- **Walk the states** the change can be in, at least dark and light, key and inactive, and
  pointed at; say plainly which of the listed states were not looked at.
- **A system prompt is the person's to answer** (a folder's access, a permission). Never press
  it; say that it is up and what each answer does.
- **A temporary switch** made to show a state (a preview of an update, a forced stage) is
  named in the hand-back while it exists and is removed before a commit.

## What the app must not assume

The Mac app is opened by the Finder, the Dock or a login item, with almost no environment.
Each of these has already cost a round.

- **The `PATH` is the system's alone.** What the app starts for the person (localixd, which
  starts the chats' agents) is looked for where their login shell looks (the macOS strategy's
  `machine/find.rs`), never on the process's own `PATH`.
- **Starting the app touches nothing of the person's unasked**: no read under Documents,
  Desktop or Downloads, and no other program run that might read there. macOS asks the person
  each time, and again after every rebuild, since a new signature is a new app to it. Read the
  app's own records and the agents' config files instead, and start a program only to repair.
  The one program the app starts unasked is its own engine: as it opens it installs localixd when
  there is none and starts `serve`, with nobody signed in yet (owner, 2026-12-17: the engine is
  the app's to set up at once, not the account's), on a thread of its own, never the window's.
- **A failure in one part never ends the app.** A panic in what the system calls goes up through the
  event loop and closes every chat. What the system or the page calls does its work through
  `localix_steady::steady` (`src-tauri/steady`), which holds it there and notes it in the app's
  `faults.log`; a new command, monitor, delegate or `run_on_main_thread` does too.
- **Nothing waits for a chance redraw.** What must be shown is shown when its cause happens,
  with the window in front or behind.
- **Nothing is written into an agent's settings or the person's home.** A terminal of the app
  is a plain terminal, with nothing of the app's in its environment, and the app installs
  nothing into an agent.

## A change is done when

One pass, and the person has nothing to send back for a detail that could have been seen.

1. The test written first passes, with `bun run check` clean at the root (and, for the shell,
   `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` and `cargo test` in
   `apps/web/src-tauri`); for a change a person sees, `bun run test:layout` too: every frame of
   the catalogue held to the geometry rules of [docs/ui.md](docs/ui.md) (Geometry, checked on
   every frame).
2. What a person sees was looked at in the running product (above), measured where placement
   matters, in the states it has.
3. It was used as a person would use it: the click, the key, the wrong input, the second time.
4. `README.md`, `CHANGELOG.md` and the doc that states the rule (`docs/ui.md`,
   `docs/windows.md`, `docs/typescript.md`, `docs/client-architecture.md`) say what is now true.
5. Nothing temporary is left: no preview switch, no debug line, no tab or terminal opened for
   the check.
6. The hand-back says what was verified and how, what was not, and what is left uncommitted.

## Running a build on this machine

`lab-fresh code` (the workspace's `plugins/ops/bin`) does all of this, with localixd, its SDK and
llx built from their working trees first, and the VS Code extension beside the app; `lab-fresh
status` says what is stale. The Mac app's steps:

1. Build: `bun run tauri build --bundles app` in `apps/web` (it builds the page first), with
   `APPLE_SIGNING_IDENTITY="Developer ID Application: Rustam Saryev (64V3JT9A64)"` on this
   machine (the identity is in the login keychain). macOS keeps what the person allowed the app
   (their Documents, Photos, Music, for the programs and agents it runs) by its signature: an ad
   hoc one is new each build, so every build would ask again; a Developer ID one keeps the answer.
2. Replace the bundle whole: `ditto` `src-tauri/target/release/bundle/macos/Localix Code.app` to
   `~/Applications/Localix Code.app.new`, then move that over the installed one (`ai.localix.code`).
   Never copy over the binary.
3. Restart: quit the running one and wait until its process is gone (an `open` sent sooner fails
   with error -600), then `env -i HOME="$HOME" USER="$USER" PATH=/usr/bin:/bin open -g -a
   ~/Applications/"Localix Code.app"`. The bare environment matters: an app opened from an
   agent's shell hands that session's variables to every terminal the person opens in it.
