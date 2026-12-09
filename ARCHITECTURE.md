# Architecture

The repository holds one product in two places. `apps/desktop` is the app, the Rust crate this file
maps; `apps/vscode` and `packages/` are the extension and the TypeScript it is built from, mapped in
"The TypeScript workspace" below:

```text
apps/desktop/    the app: the crate (Cargo.toml, src/, tests/, bench/), its pages' sources
                 (ui/, editor/), packaging/, scripts/ (bundle, disk image, e2e, the API's
                 script client), e2e/ and demo/
apps/vscode/     the extension: extension/ (the VS Code host) and page/ (its webview)
packages/        the TypeScript shared by the clients: contracts, patch, view, core, runtime, ui
site/            code.localix.ai
docs/  config/   the rules of both halves; config/ is the TypeScript workspace's
scripts/         the TypeScript workspace's checks
```

Cargo's workspace (`Cargo.toml`) and Bun's (`package.json`) both sit at the root; each builds only
its own half. Paths below that start with `src/` or `tests/` are the crate's, in `apps/desktop`.

localix-code is one crate: a library and the `localix-code` program, which is the app. The app is
the server: it owns the window, the terminals, the board and the database, and serves one API on
a unix socket. It has no command line: the program takes no argument, and only the person opens
it (the Finder, the Dock, Spotlight); nothing else starts it. Every other party only connects:
scripts and the end-to-end run call the API (`apps/desktop/scripts/api.mjs`). A terminal of the app is a plain terminal: nothing
of the app is put in its environment, and a program in it does not control the window. The agent
in the app's chat controls it through MCP (`agent/`, [docs/agent-mcp.md](docs/agent-mcp.md)). The
desk knows no model and no agent. This file maps the
modules; `docs/architecture.md` is the architecture they follow (owners, the change feed, consumers,
the store) and how to add to it.

```text
a second app opened   scripts/api.mjs            the clients (start/app.rs via client.rs; a script)
        \                  /
         JSON-RPC 2.0 lines over a unix socket (wire.rs); server/api.rs is every method, once
        v                v                    an agent in the chat: MCP over HTTP on 127.0.0.1,
                                              a token per chat (agent/, server/agents.rs)
Localix Code.app                  the server (server.rs): lock, socket, one thread per connection;
        |                     opened by the person; nothing else starts it
        v
desk/                         the window tool's actions over a project's tabs; the app's life
   |        |         |
   v        v         v
browser/  terminal/  board/          agent/  what an agent in the chat is served (MCP)
```

## The TypeScript workspace

Localix Code for VS Code, the extension, lives in the same repository as the app's other half,
under its own layers and rules ([docs/typescript.md](docs/typescript.md), S1–S23), checked by its
own gate (`bun run check` at the root, `.github/workflows/vscode.yml`):

| Path                    | What it holds                                                               |
| ----------------------- | --------------------------------------------------------------------------- |
| `packages/contracts`    | Layer 0: brands, the view model, ops, the bridge (host ↔ page), decoders    |
| `packages/patch`        | Layer 1: unified diffs parsed and applied, sans I/O                         |
| `packages/view`         | Layer 1: the view state's reducer and the selectors the ui draws by         |
| `packages/core`         | Layer 1: the client of localixd, `step(state, input)`, sans I/O             |
| `packages/runtime`      | Layer 2: a host's loop around the core, its effects, the daemon's link      |
| `packages/ui`           | Layer 2: the React chat that draws the view model and emits intents         |
| `apps/vscode/extension` | Layer 3: the VS Code host (the daemon's process, editors, diff, webviews)   |
| `apps/vscode/page`      | Layer 3: the page inside the editor's webview: the bridge and the ui        |

`config/layers.cjs` is the one table of which may depend on which; `packages/*` never import
`apps/*`, and the two apps never import each other. The app's chat runs these same packages
(`apps/desktop/ui/chat`, bundled into `apps/desktop/src/acp`): the Rust side holds no ACP client
of its own. It passes localixd's lines through unread (`acp/pipe.rs`) and answers only the page's
asks of the window (`acp/asks.rs`: open, exists, context, show, git, keep, copy).

## Module boundaries

The root of each layer wires its parts together; it does not accumulate every handler.
Public paths stay stable through re-exports; implementation modules stay private.

| Boundary | Modules |
| --- | --- |
| Board data and rules | `board/model.rs` is the serializable vocabulary; `board/cards.rs` allocates cards; `board.rs` owns worker transitions. Neither depends on the desk or the UI. |
| Tool calls and events | `desk/call.rs` renders and masks answers; `tab.rs` validates tab keys and kind-specific fields; `actions.rs` dispatches (`close.rs` and `list.rs` are closing tabs and saying what is open, `snapshot.rs` the window's state a chat's agent reads first: project, work session, Git from `git/line.rs`, what waits for the person from the Event Center; `args/contract.rs` reads the `window` tool's contract every host shares, `packages/contracts/src/window-tool.json`, for its shared fields, actions and words); `steps.rs` checks a call's steps, runs them in order on the tab the step before used and stops at the first that fails or misses (`missed`); `heard.rs` adapts window events; `writes.rs` writes what they change on one writer thread, in order. |
| Application flows | `desk/board_ops.rs` applies worker operations; `restore.rs` reopens ledger rows; `layout_moves.rs` mutates tab placement; `layout_drawn.rs` projects the kept layout into browser keys. |
| Pages, in Chrome | `desk/chrome.rs` makes a call of the `window` tool on a page (`open` with kind `browser`, anything on a `w…` tab, the pages in `list`) one MCP `tools/call` of Localix Code for Chrome's `window` tool, carried by localixd (`_ai.localix/browser/call`, `terminal/daemon/chrome.rs`); Chrome's answer is the tool's. Chrome not reached (`Unreached`: no extension connected, a localixd too old to carry it), the agent is told what to install and to tell the person, and every chat offers the extension over its composer from then on in the run (`desk/chat_tips.rs`); Chrome reached, the offer goes. The desk keeps no state of a page. |
| Native UI | `browser/host_commands.rs` is the event-loop protocol; `host_events.rs` handles native events; `host_dispatch.rs` carries out commands (a terminal view's, `host_dispatch_term.rs`, a web address the person followed among them, opened in their Chrome, else their default browser); `host_keys.rs`, `host_newtab.rs` and `host_panes.rs` (the Pane menu) adapt user actions. |
| Deck and tabs | `deck_build.rs` constructs views; `deck_layout.rs` places them; `deck_panes.rs` lays a split tab's tree out and holds its dividers' views; `deck_drop.rs` works out what a carried tab's landing beside each pane and side lays out, and drags dividers; `deck_preview.rs` lays the window out as a carried tab's landing would while the tab stands there: the tab's own view where it would land and the panes beside it making room, the views themselves, each terminal keeping its grid until the drop, and nothing told to the layout. `glide.rs` (the geometry; `glide_macos.rs` plays it, `glide_other.rs` elsewhere moves nothing) draws each view a layout moved from where it stood to where it stands, by Core Animation springs added to the view's own layer and played by the system: the view is laid out once, with no timer and no frame callback of the app's. `motion.rs` holds the timings, the token sheet's. What a carried tab's pointer means is `carry.rs` (one state for the gesture, from the side's words) and `carry_zones.rs` (where it lands, from the panes as they lay, with a margin so the target never flips), carried out by the loop in `host_carry.rs`; `deck_side.rs` brings a place of the side to the person, the side opened first (its search, its Git view); `deck_keys.rs` is the keyboard on the panes (a way to a pane, a divider's step, even, whether the pane in use is zoomed, which pane takes the keys); `deck_render.rs` sends state as data; `deck_bars.rs` tells the browser's toolbar and the status bar, whose own items (what runs for the app out of sight: localixd, and each process to come) are one list worded in `status_items.rs`. `tabs_transfer.rs` moves existing views and `tabs_layout.rs` sizes them. |
| Terminal view | `browser/term_view.rs` draws a terminal from its `surface::Frame`; what every platform shares is beside it: `theme.rs` (a terminal's colours, light and dark: the text colour of the window's tokens in `frame.css`, and its own palette), `layout.rs` (a row as fills, runs of text pinned to columns and lines), `overlay.rs` (the cursor and its blinking, the line under a program that ended, the scrollbar), `boxes.rs` (box drawing and blocks as lines), `draw.rs` (a row, the cursor and the scrollbar as strokes of a platform's `Pen`), `painter.rs` (each row's picture kept by what it shows, `rows.rs`; a whole frame's picture, for an agent's `screenshot` and `apps/desktop/tests/view_pixels.rs`; the platform's canvas is its `Backend`), `acts.rs` (what the person's keys, pointer, wheel, menu and the settings mean, the same on every platform), `spoken.rs` (each row's text kept by its id, and what VoiceOver is told of new output). On macOS: `macos/canvas.rs`, `fonts.rs` and `text.rs` (Core Text into a transparent, premultiplied bitmap; `apps/desktop/tests/view_bench.rs` its speed), `macos/shot.rs`, and the view in the window: `macos/view.rs` (an NSView of its own, placed in its window by `place.rs` and taken out of it with all that calls it as its tab lets it go, a layer per row in view by the row's id, and the cursor's, an input method's, the ended line's and the scrollbar's over them; what it keeps, `state.rs`), `paint.rs` (sized from its pane by the window's layout alone, drawn on the session's change, nothing out of sight, and out of sight once seen its grid kept; the look from the settings, the system's accent, Increase Contrast and Reduce Transparency), `layers.rs` (the cursor's blinking a Core Animation animation, no timer of the app's), `hold.rs` (the grid kept while a divider of its split or its window's edge is held, the rows clipped to the pane and raised to keep the cursor's row in view, the grid told once as it is let go: held while the window's layout says a divider is (`Face::hold` from `deck_layout.rs`) or AppKit says the window is in a live resize, both asked anew each time, so no lost message can leave a grid held), `events.rs` (keys, focus, secure input), `pointer.rs` (selection, mouse reports, the wheel, its menu; a display link only while a selection is dragged past an edge), `links.rs` (the link under the pointer while ⌘ is held, and ⌘-click), `bar.rs` (the scrollbar's fade, pointing and drag), `ime.rs` (NSTextInputClient), `keymap.rs`, `access.rs` (NSAccessibility: a text area of the screen's lines for VoiceOver, new output read out), `ns.rs` (the AppKit messages it sends) and `probe.rs`, `probe_more.rs` (what display checks do to it, `Browser::term_probe`; a window's terminal views counted, `TermProbe::Views`). On Linux: `linux/canvas.rs`, `fonts.rs` and `text.rs` (Pango into a Cairo image surface, fonts through fontconfig), and the view: `linux/view.rs` (a GTK drawing area of its own in the window's box, shown as its tab is, destroyed with its handlers and its timeout as the tab lets it go; to AT-SPI a terminal by role and name, not yet its text; what it keeps, `state.rs`), `paint.rs` (the pictures laid over the solid ground in the draw signal), `events.rs` (keys through GTK's input method, focus), `keymap.rs` (GDK's hardware codes and modifiers), `pointer.rs` (selection, mouse reports, the wheel, its menu; a frame clock callback only while a selection is dragged past an edge), `hover.rs` (links under Super, the scrollbar), `blink.rs` (one timeout of half a period, only while the cursor blinks) and `probe.rs` (checks and the agent's picture). A panel's view is a page or this view (`browser/panel/face.rs`); on other systems `term_view/blank.rs` stands in. |
| Platform and scripts | `browser/platform.rs` is the platform facade; `platform_views.rs` handles native view behavior; `webview_scripts.rs` waits for scripts across navigation. |
| Terminal and storage | `terminal/session.rs` owns lifecycle; `terminal/room.rs` says how many terminals the machine has room for (its memory and open-file limit, docs/windows.md), which `desk/term/room.rs` holds the desk to, refusing one more rather than ending one that runs; `session/input.rs` (a call's text and keys made into bytes, and the screen as it was before them, which a later wait counts from), `output.rs`, `read.rs` and `wait.rs` own input, output, what is read of the screen, and waits (the reader's one deadline: while a program holds its frame back, its wait for output ends when the hold's second does, so the hold is let go of and the view told with nothing more written; there is none while no frame is held); `session/told.rs` tells whoever listens of the program's notes and of each command the shell ended (and whether the person's own keys typed it), and keeps one of theirs that ended unseen, and a bell its program rang unseen, until they type. `terminal/screen.rs` is a session's screen: the program's output through its filter (`screen/safe.rs`) into the terminal core, what a command left on put right when the shell says it ended, and while a program holds a frame back (synchronized output) the frame before, the one the view shows. `terminal/core.rs` is the terminal core: libghostty-vt, linked statically through its raw bindings (`ghostty-vt-sys`), behind one handle that is fed output, resized (the lines wrapped again) and read for the modes a program set, its history held to about 10,000 rows; `core/frames.rs` is a frame a program holds back (synchronized output): its bytes kept unwritten from its begin until it lets go, a begin or a release a read cut in two kept whole for the next, so the terminal holds the frame before for the view and agents alike, with nothing read or copied for them, and the frame written whole as it ends, or let go of after a second, on a resize or past 8 MiB (a query inside it is answered then); `core/text.rs` reads the rows in view as text and as text to look in by the core's own formatter, and the last lines of history and screen a chat attaches (`Session::last_lines`), `core/effects.rs` what the core does on its own (its replies to a program's queries, its name for XTVERSION, its terminfo name, the `TERM` of `terminal.rs` its programs are given, and its size: the grid and the cell in pixels the view's last resize gave, zero before one), and `core/marks.rs` what a shell said of its commands (OSC 133: the last step, whether the cursor is at a prompt, and whether a cell is prompt, input or output); `core/render.rs` makes a view's frame from the core's render state (the first half of an update under the terminal's lock, the rest after; a change of the cursor, the colours or the modes alone is a frame too, as the library's dirt covers rows only, and the cursor's row always carries its cells); `core/cell.rs` reads each changed cell of it, a plain one from its raw value alone by the places `core/cell_bits.rs` reads once from the library's type manifest, `core/style.rs` reads a cell's look as the view's, `core/keys.rs` and `core/mouse.rs` encode keys (the keyboard protocol, Option as Alt per side, Shift+Enter a line feed until a program asks for the protocol), the pointer, focus reports and pastes as the program asked, `core/select.rs` selects by the core's gestures and copies, `core/find.rs` finds case folded for every script over the core's text, `core/links.rs` reads the link at a cell (one a program gave, OSC 8, or an http or https address in its logical line), `core/clip.rs` records a program's copy (OSC 52, plain text of at most a mebibyte; a read is never answered) and its bell for the window to decide on, `core/scroll.rs` scrolls the view, and `core/handles.rs` holds their encoders; these are the only files that name the crate (`apps/desktop/tests/core_screens.rs` holds the core's last screen of each recorded session to the one kept). `session/surface.rs` is a session as its view draws and acts on it (`surface::Surface`); a frame a program holds back is drawn once it is in the core, whole. `session/record.rs` records a terminal's raw output and resizes as asciicast v2 when `LOCALIX_CODE_RECORD` names a folder (development only). `terminal/marks.rs` counts the prompts a shell says it shows and the commands it says it started and ended, `terminal/hooks.rs` has the person's zsh or bash say so, `terminal/notes.rs` keeps what a program asks to tell the person, for the Event Center, and `terminal/status.rs` what a program says of its state (OSC 7501: its grammar in `status/parse.rs`, its records, and in `status/lines.rs` the line each has for the person, kept in place until they type in the terminal), whose query `session/status.rs` answers through the terminal. `store.rs` manages connections; `store/schema.rs` contains unchanged, append-only SQL steps. |

### Rules the tests check

`cargo test --test architecture` reads the module tree from `apps/desktop/src/lib.rs` (a file reached by
`#[path]` is in the module that declares it) and checks: every file in `src/` is in that tree,
opens with a `//!` and holds at most 300 working lines; each top-level module uses only the
others its row of the module map allows (`apps/desktop/tests/architecture/module_map.rs`, written from this
file: the foundations (`paths`, `store`, `wire`, `view`…) use nothing of the crate, the kept owners
(`projects`, `ledger`, `layout`, `board`, `feed`) nothing above them, the window (`browser`) no
domain, and `agent` nothing of the crate), with each real dependency the map does
not draw named there as an exception with its reason; the top-level modules form no cycle; no
working file holds an inline test module (tests sit in `x_tests.rs`); only `terminal/core.rs` and the
files under it name the terminal core's crate; and nothing pulls in an async
runtime (no such dependency in `apps/desktop/Cargo.toml`, no `async` or `await` in `apps/desktop/src/`). Paths are read from
code only, never from comments or strings: `crate::x`, grouped `crate::{x, y::z}` and `super::`
that climbs to the root. Store tests fingerprint existing migrations. These checks run with the
normal tests in CI.

## Layer map

- **`projects.rs`** is the scope everything is kept in: a project is a folder (the root localixd finds for
  what the person opened: the nearest `.git` at or above it, never above home), a row of `projects` found by its
  canonical path, never by its name; Home (`~`) is the project of what has no folder. Two of one
  name are told apart by the folder above (`labels`). Under a project: its tabs (the ledger), its
  board, its Event Center events, and its agents (`--as NAME`: an agent's own tabs and notes within
  the project). Every call names its project (`project`: a folder; `agent`: a name within it), and
  the desk resolves it before anything is done (`desk/scope.rs`).
- **`ledger.rs`, `desk/ledger.rs`, `desk/restore.rs`** are the ledger of a project's panes: every pane the window opened
  for it (a page, a terminal, the board) is a row of `panes`, from `own` (the one place a pane becomes
  someone's) to `gone` (the one place it ends); a closed one is the project's history (the newest
  200 kept), one still open when the app quit is what it opens again (`reopen_project`: the same
  rows, pages at their address, the person's shell in each terminal's folder with its last screen
  above, dimmed, from `screens`; a program is never run again, but a coding agent it ran goes on:
  `desk/agent_resume.rs` keeps it as it is seen in front, in `agent_sessions`, and
  `desk/agent_relaunch.rs` types the command that resumes its session once the shell says its
  prompt is ready, and only into the shell at a prompt nothing was typed at, built again from
  the agents' lists, `browser/agents_resume.rs`, `agents_policies.rs` and `agents_words.rs`). A page of the built-in browser an older ledger holds is read and skipped:
  pages open in Chrome now. The window is told each project's past as it changes
  (`Browser::ledger`): the window keeps none of it.
- **`layout.rs`, `desk/layout.rs`** are the layout (`docs/windows.md`): the windows, each window's
  workspace of a project, each workspace's tabs in their places and each tab's tree of panes (a
  split is one tab of several panes; `layout/geometry.rs` is where a tree's panes lie, plain
  maths both the window and the desk ask). `desk/layout.rs` is its one owner: a pane placed in a tab of its
  own as it opens (in the same transaction as its ledger row), taken out as it closes, put beside
  another, a tab zoomed on one pane (`layout_zoom.rs`), a project or a tab shown; each change
  with its notices (`Window`, `Workspace`, `Tab`). `desk/layout_agent.rs` is the layout as the
  window tool reaches it: `open` beside a pane, and where `list` says each pane is.
  `desk/beside.rs` joins panes to a work session, and `desk/sessions.rs` finds a session when
  no anchor was supplied. `desk/work_surface.rs` puts terminals and files in the central
  stack and the agent in the right-hand pane. The layout keeps the session identity apart from
  the panes. A call from a terminal is known by the terminal its program descends
  from (`terminal/lineage.rs`, the connection's process from `wire/peer.rs`), and the links
  between a pane and its terminal kept while both are open (`docs/windows.md`, Agents).
  It outlives the app, so a project opens again with the same tabs, places and splits.
- **`browser/`** is the window: a `tao` event loop on the main thread, a `wry` WebView for each
  of the app's own pages (the strip, the side, a panel's page: the board, Settings, a chat), the
  terminals' views, screenshots. It has no browser of its own: web pages open in the person's
  Chrome (`desk/chrome.rs`, below). The page probe (`probe/`: its start, which keeps the builtins
  it uses as they were at install and answers only its host's calls, the snapshot, the page's own
  requests, what the page tells, frames, the outline, refs found again, actions, typing, keys,
  find, evaluate) is kept and checked here (`ui/tsconfig.probe.json`, its tests) and built by
  Localix Code for Chrome (`apps/chrome`), which runs it in Chrome's tabs; the app embeds it no
  more.
  The window is an ordinary one, put away only when the person asks (`presence.rs`). `host` takes the main thread and runs the server on another; a `Browser` handle sends it
  commands. Panels are tabs whose page the caller paints (terminals, the board, Settings). A
  web address the person follows (Command-clicked in a terminal, a link in a chat's answer, the
  app's own links) opens in their Chrome, else their default browser (`platform::open_web`); a
  file no tab takes opens in the app the system opens it with (`Cmd::Outside`).
  The window shows one project at a time (`scope.rs`): its tabs are the ones listed, what the person
  opens is of it, its history is the one the menu lists, ⌘1…9 are its tabs. The strip's page is
  drawn in three views of its own (`deck.rs` `Part`): the bar (crumbs of where the shown tab is: its
  project, its menu every project and Open Folder; the tab, its menu the project's tabs), the side, and the view under the strip (a terminal's find row, the start of a new tab). The
  switcher's menu
  (`host_project.rs`) lists the projects the app knows, Open Folder… and Close Project. A tab an agent opens or shows in another project opens out of sight there, and that
  project is marked in the switcher until the person goes to it: the window never jumps from what the person looks at.
  The side lists the project's tabs; a terminal that runs a coding agent (`agents.rs`, by its
  command) shows the agent's mark. `agents.rs` is the terminal's list of agent programs (a
  command, how it takes a first prompt and goes on with the last session, its mark), which is
  not localixd's: localixd lists ACP harnesses and the adapters it installs, which a terminal
  never runs, so the two share only a command's name, and under its name the title its program sets (OSC 0/2, kept
  aside by `terminal/screen.rs`); a terminal whose program says it is at work (OSC 7501) carries
  a still ring on its icon (`Browser::working`, `strip/marks.rs`). The person's settings (`settings.rs`: theme, transparency,
  fonts, which Option key is Meta in a terminal, the shortcuts they changed) are kept in `settings.json` under the config directory and
  shown in a tab of the window's own (`host_settings.rs`, `settings.html`). Resume agents and
  Finished commands are localixd's to keep, for every client of the machine
  (`_ai.localix/prefs/*`, keys `desktop.resume-agents` and `desktop.command-notice`): held in
  memory by `settings_daemon.rs`, read as the app opens and again as the connection is made
  anew, replaced by what localixd tells of any client's change, and the person's change set
  there by the desk (`Heard::Setting`, `desk/prefs.rs`) over the one client of
  `terminal/daemon/` (`prefs.rs`). Every shortcut
  (`shortcuts.rs`) is a click the strip already knows, fired by the app's hidden menu
  (`app_menu.rs`, macOS), so a key, a menu item and a button never do different things. The app
  is a regular Mac app inside its bundle (`platform::dock`): Dock icon, menu bar (Localix Code, Edit,
  and a menu for each group of shortcuts), and nothing it does for an agent activates it; only the
  person's own acts do (`appkit::activate`). What the person does to the app itself reaches the desk
  as `Heard`: `Quit` (⌘Q, the Dock's Quit and logging out, through `applicationShouldTerminate:`;
  closing the main window, as ⌘Q does) and `Reopened` (the Dock icon, opening it again).
  `desk/lifecycle.rs` decides: a quit asks first (`Browser::confirm`, the system's alert) while
  terminals run a program, then stops the server (`Desk::on_quit`); a reopen brings the window on
  the project used last, as it was left (its ledger), else the person's login shell in it. The
  main window's minimize button does not minimize: it puts the window away, out of sight and
  still drawing, until the person opens the app again (`nspanel.rs`; another window's is the
  system's), and the green button uses the system's zoom on
  the current desktop rather than a separate full-screen Space. `appkit.rs` holds AppKit's common messages
  once. A split (one tab of several panes) is drawn from the tab's tree as the
  layout tells it (`Arranging::tree`), laid out by the layout's geometry (`deck_panes.rs`): every
  pane in its rectangle, the one in use with the toolbar, and a view of the strip's page over each
  divider (a pool, made as a tree needs them), dragged to resize on either axis. A page or a terminal takes its own clicks, so the window
  hears of presses through the system (`presses.rs`, a local event monitor) and a press on another
  pane of the tab makes it the one in use (`host_split.rs`). Another tab shown shows alone, and its
  project keeps the split in the layout: any of its panes shown again draws it as it was. Each split
  the person makes or undoes, each new pane they ask beside one (⌘D, in the folder of the
  terminal beside), each divider let go of or moved by a key, the tab made even, the pane they
  focus, the pane they zoom and each tab they drag is told to the layout (`Heard::Split`,
  `Heard::SplitNew`, `Heard::Whole`, `Heard::Resized`, `Heard::Equalized`, `Heard::Focused`,
  `Heard::Zoomed`, `Heard::Moved`); the
  Pane menu's keys work from the pane in use by the layout's geometry (`deck_keys.rs`,
  `host_panes.rs`); the
  layout tells every window its tabs back (`Cmd::Arranged`), and the window draws them so, keeping
  only what waits to be heard (`split.rs`). A split is listed in the side as one row of its panes.
  The app has several windows (`windows.rs`, docs/windows.md): each a deck with its own panes, the
  first the main one. One is the window in use, as the system's key window is:
  the loop picks the window an event is for before it acts (a pane's command goes to the window the
  pane is in, a press makes its window the one in use), so a deck's code acts on one window. Pages
  take their ids from the app's places (`popup.rs`) and share the app's first page's WebKit
  configuration, in whichever window they are. ⌘N opens a window on the project, with the person's
  shell (`Asked::Window`); one closed takes its tabs with it. A tab dragged out of a side's list
  is one gesture in one state (`carry.rs`, `host_carry.rs`), its card drawn in a small window that
  follows the pointer (`chip.rs`): over its window's panes it stands where it would land
  (`deck_preview.rs`); past its window's edge it becomes a window of its own (`host_tear.rs`,
  `deck_tear.rs`), its views moved there as they are; over another window's list it goes into that list. The window's layout (the strip, the side, the pages) is `deck_layout.rs`;
  the menus a right click opens, a tab's and a panel's, `host_tab_menu.rs`.
- **A page that never came** is the tab's to say (`unloaded.rs`): the view tells of a load that
  starts and one that ends, never of one given up, so a tab whose document is blank is asked
  now and then whether its view still loads, and shows one line under the address it keeps.
  What came as a file to keep (the app downloads nothing) leaves the same blank tab and gets
  the same line, said by the file's name. A picked file that is no text is such a page: the
  loopback server (`served.rs`) gives it its type, and WebKit shows it or does not.
- **`board.rs`, `board/`** are the board: its cards and the rules every move keeps (one card in Doing
  per worker, a worker acts on its own cards, Done is the person's), the person's actions from the
  window (`person.rs`), the board as text for the agent (`text.rs`), where it is kept
  (`store.rs`: the project's row in the desk's database, written out to the project's
  `.localix/board.json` by `desk/board_file.rs`). The React page (`apps/desktop/ui/board`) takes whole
  snapshots through `entry.jsx`, draws keyed cards and owns inspector drafts, drag placement
  and keyboard focus. `desk/board.rs` acts on a board's tab (`interact` with an `op`);
  `desk/board_session.rs` knows the work session a board's pane or a caller's terminal is in: the
  board is a document of the session it was opened from (one pane, moved when it is opened from
  another session, never a row of the side), each card remembers its session, and the page
  filters to it while the person leaves the filter on.
  `desk/board_told.rs` gathers what the person does into one note, told as a comment is. A card the
  person runs by an agent (`desk/board_run.rs`) is handed to its worker and the agent started as a
  terminal of theirs, as "+" starts one; run in a chat, a new chat of the session's companion kind
  opens beside the board and sends the card's first message once its page has linked
  (`desk/board_chat.rs`, `Told::Start`), its agent working the card as the worker it names.
- **`terminal/`** is a session: a program on a PTY, its screen kept by the terminal core. What
  is typed is queued and written by a thread of its own, so a program that reads nothing never
  holds the window. Output is untrusted. The core gets all of it and answers a program's
  queries itself (its replies queued and written by the session after the screen's lock); what
  the app reads beside it (titles, notes, status, marks) `screen/safe.rs` only observes, and a
  program's copy (OSC 52) reaches nothing. A terminal's tab is a panel the window draws from the
  session (`browser/term_view`, through `surface::Surface`), which its session holds
  (`terminal::View`), wakes as its screen changes (`Session::on_changed`) and lets go of as it
  closes. The keys the person types reach the session through its `Surface` (`Surface::key`,
  and `Surface::text` for what an input method commits), made into the bytes the program asked
  for there, and the window still says, once, as the shell says a
  command the person typed ended, whether they saw it end (`panel::unattended`: in sight in the
  key window of the app in use, or it ran less than Settings → Terminal says): when not, the
  window tells the desk (`Heard::Unattended`), which keeps it in the session for the Event
  Center. A terminal starts with the caller's environment and the terminal's own capabilities
  (`terminal/environment.rs`: `TERM`, colours, a locale), and nothing of the app's: no variable
  names it, and the app's program is not on its `PATH`. A call names its terminal by its
  lineage (`Desk::pane_of`).
- **`terminal/daemon/`** is a terminal localixd runs and keeps the screen of
  (`_ai.localix/terminals/*`), shown in a tab as a session is, through `surface::Surface`
  (`DaemonSurface`). The app speaks only the protocol and imports none of localixd's crates: one
  connection to the shared `serve`'s socket for every terminal shown (`client.rs`, a WebSocket
  of its own in `ws.rs`; a writer thread takes from a bounded queue, a reader thread hands each
  terminal its frames), started when none answers (`desk/term/daemon.rs`: the app's localixd as
  `acp`, looked for on the login shell's `PATH`), and made again when the daemon restarts, each
  terminal still shown attached anew or told it is lost. Its types are generated from the
  daemon's schema by flowapi (`apps/desktop/generated/terminals.rs`, from the components
  `generated/terminals.openapi.json` names; `apps/desktop/scripts/gen-terminals.sh`), and a test
  holds the file to the schema's digest (`generated/terminals.digest`). `screen.rs` keeps the
  frames and makes the view's, `keys.rs` names the person's keys as the contract does,
  `pointer.rs` the pointer (in cells: the program's while the frame says it reads the mouse,
  else this viewer's own selection by the app's gestures), and `links.rs` finds where a link the
  daemon names is written in its row. The selection, a copy, a find and a link are each viewer's
  own in the daemon; the window's thread waits only for what it must show at once (a copy's
  text, a find's count, a link), half a second at most. A tab shows one only while
  `LOCALIX_CODE_DAEMON_TERMINALS` is set where the app is opened; what the contract does not
  carry yet does nothing there, marked `GAP` in `surface.rs`. The same connection carries the
  person's settings localixd keeps (`prefs.rs`: the map read, a key set, `prefs/changed` handed
  to one hearer, the map read again on a connection made anew), with or without the switch.
  `apps/desktop/tests/view_daemon.rs` holds its pixels to the app's own terminal's.
- **`files.rs`, `files/`** are a project's files as the window shows them. Every byte of them
  is localixd's: the port `ops::Files` lists a folder, reads a file with its SHA-256, writes
  one only over the version it names, follows a root (`files/changed`), and makes, names,
  moves or trashes an entry without ever writing over another; `desk/files_daemon.rs` is it
  over the app's connection to the daemon (`terminal/daemon/files.rs`, `files_watch.rs`: one
  watch of a root however many hear it), and `files/ops_disk_tests.rs` the tests' stand-in on
  the disk. What stays the window's is how it shows them: a folder's order and what no tree
  shows (`files.rs`), the folders a person left open (`kept.rs`), a file's text as an editor
  holds it, its line ends and its mark of byte order (`text.rs`), what was left unsaved
  (`drafts.rs`), and what the person may ask of an entry (`ops.rs`). `watch.rs` over
  `fsevents.rs` and `inotify.rs` is the system's watch the Git view still takes (every path of
  a whole subtree, no timer). They know nothing of the window. `desk/files.rs` reads and
  follows the trees in sight and tells the window only what is new, through the feed;
  `desk/files_ops.rs` does what the person asks of an entry and says in the tree what is
  refused; the side draws them (`browser/tree.rs`, `tree.js`, `host_tree.rs`).
- **`git.rs`, `git/`** are a project's Git, knowing no window and no desk. Pure: the status read
  into conflicts, staged and changes (`status.rs`), their line counts (`numstat.rs`), the newest
  commits a snapshot keeps (`log.rs`), the state the
  side is told (`state.rs`), an operation from a page's words checked against the last snapshot
  and the commands it runs (`op.rs`), what is asked first (`asks.rs`), a failure in the person's
  words (`failure.rs`), one change block as a patch of its own, applied only where the page saw
  it (`hunk.rs`), and which changes on disk matter (`filter.rs`). Thin: Git on the login shell's
  PATH within a deadline (`run.rs`, through `agents::run_fed`), a snapshot read (`read.rs`), a
  file's comparison (`diff.rs`), what a chat attaches of the changes or a commit, cut at 200 KB
  (`gather.rs`, the cut pure), an operation done (`act.rs`), and one worker per project
  (`repo.rs`): operations in order, a read after each and as the disk changes (one at a time,
  300 ms after the last change heard), each snapshot numbered and told to whoever holds the
  project's `Repo`. The side holds it while its Git view is in sight (`desk/git_view.rs`, which
  asks in the window's dialog and tells `Browser::git`), each diff tab while it is open, each
  window's status bar for the project it shows (`desk/git_status.rs`, `Browser::git_status`,
  whether or not the Git view is in sight), and each chat for its project: the bar and a chat's
  chips read the same snapshot, so they count the same. A
  project folder may hold several repositories: `nested.rs` finds them a bounded walk down (at
  most three folders, past `node_modules`, `target` and hidden folders) and names the one a path
  belongs to (a diff tab's), and `census.rs` lists them with their branch and changes, kept
  true by a watch of the project while the view is in sight (`census_watch.rs`), and says which
  one the view shows; the desk opens that one's `Repo` (`desk/git_repos.rs`).
- **`compare.rs`** is a turn's changes the chat showed (Open diff, Review all) as a document
  kind, found by its role (`Kind::shows_changes`): the chat makes each file's patch from its
  text before and after (`packages/patch` `createPatch`, the whole file as context) and asks
  `compare`; the tab draws them on the diff page (`git_diff::page`), each file a section under
  its path, with no Git action, and holds nothing past a restart.
- **`git_diff.rs`, `git_diff/`** are a file's comparison as a document kind, one tab per path
  (`Kind::shows`), found by its role (`Kind::compares`) so the desk names no kind; it is told
  the comparison again on each snapshot of its project, and sends what the person does in it
  (a change block or the file staged, unstaged or reverted) to the project's worker. The page
  receives comparisons as data without access to the checkout.
- **`editor.rs`, `editor/`** are the editor's page: a vendored editor core and one script a
  language (`vendor/`, built by `apps/desktop/editor` from pinned packages, each run by its SHA-384),
  with the page's own script. A page loads the core and the language of its file, never the
  others; `editor/language.rs` tells that language from the file's name, and from the program
  its first line names where the name says nothing. A Markdown file's page also loads the
  vendored script that draws it as a document to read (`preview`: the lab's own renderer,
  taken as the published package, never by path), and opens showing that; the page loads
  nothing from outside, so a picture is its words. `desk/edit.rs` opens a file into a tab,
  held to its caller's project (`within`), and
  `desk/edit_disk.rs` is that tab against the disk through `files::ops::Files`: the news of a
  change, and a save that writes only over the version the page was last told. `desk/edit_moved.rs` keeps a tab on its file
  when the file is named anew or moved in the tree, and `desk/edit_link.rs` follows a link of
  a document to another file of the same project, opened as one picked in the tree is.
- **`desk/`** is the `window` tool. A `Call` (its project and agent, directory, environment) and a
  JSON object in,
  text out. Its arguments are checked against its schema (`args.rs`) before anything is done: a field
  it does not know, or one a tab does not take, is refused with what it takes. Its guide
  (`args/guide.rs`, a topic a file in `args/guide/`, and each kind's `About::guide`) is the one
  text of how an agent uses it, a topic at a time (the tool's `guide` action; the `commands`
  topic is the short commands' table); the tool's description is built from it (the overview's
  lead and a line a topic). A page lives in
  the person's Chrome and is acted on there, by the refs of its outline (`[e12]`), never by
  coordinates (`desk/chrome.rs`). The registry says who owns which tab (`t2`, `f1`) and holds what the person said about it;
  nothing acts on a tab its caller does not own. A board and a file are kinds of tab like a terminal (the board a document of a work session, `desk/board_session.rs`):
  `open` gives it, `interact` acts on it with an `op`, so the tools stay one surface.
- **`store.rs`, `store/schema.rs`** are what outlives the app: one SQLite database (`paths::database`), one writer,
  its schema the list of steps it applies in order: `projects`, and under each its `panes` (with
  their `visits`, the built-in browser's, kept and read no more, terminals' `screens` and the coding agent each ran, `agent_sessions`), its board (`boards`) and its Event Center events
  (`center_events`); the layout (`windows`, `workspaces`, `tabs`, `pane_nodes`); the person's
  `answers` to offers; the change feed. Everything of a project
  goes with it (`ON DELETE CASCADE`).
- **`feed.rs`** is the change feed, the desk's one way to say that something changed. A kept owner
  (the boards and the layout: `Window`, `Workspace`, `Tab`) writes its notice, `{entity, op}`, in
  the transaction of its rows; a live owner (the registry of notes, the panes (`Pane { owner,
  key }`), the terminals, the asks) records it under the lock of its
  change. Each consumer has a name, a cursor kept in the store and a thread of its own, reads every
  notice at least once, re-reads the owner for what it needs, and reconciles from the owners after a
  notice it could not handle. Notices of what does not outlive a run (a pane, a terminal) are passed
  over after a restart. The entity kinds are one enum every consumer matches whole. Its consumers:
  `desk/relay.rs` tells subscribers (`comment/added` to the tab's owner and to the subscribers
  in the terminal an agent's call opened the tab from, whatever project that call named, so a
  session that went into another repository still hears of its pages; `tab/changed` and
  `tab/closed` to the tab's owner; `board/changed`, with the board as it is now, to every agent of its project)
  through the server's hub; `desk/center.rs` is the Event Center; `desk/board_file.rs` writes boards out.
- **`desk/center.rs`, `desk/center/`** are the Event Center: what waits for the person, gathered from
  its sources (`event.rs`: what an event is and how it is shown; `sources.rs`: the agent's asks, a
  card in Review or blocked; `terminals.rs`: a program that ended, its notes, what it says of
  its state, and a command the person typed that ended unseen) whenever the feed says something changed, kept in its journal (`journal.rs`:
  `center_events`, open and settled, with the person's marks), and shown under the strip's bell with
  buttons that take the person's own paths. An event says how it is shown (its section, tone, and
  each button's role), so the window holds no table of kinds. Where an event leads is said by the
  thing it is about, never by how that is reached (`leads.rs`: a tab, a board, an agent's
  session), and found in the window or opened in it in one place: a session that runs outside
  the window is continued by its agent's program (known from the caller's processes,
  `terminal/lineage.rs`; the words that continue it are a column of the agents' table,
  `browser/agents.rs`) in a terminal of its project, in its own folder.
- **`surface.rs`, `surface/input.rs`** are what a native terminal view and a terminal say to each other, as plain data: the frame it draws (rows by a stable id, cells, styles, colours, the cursor, the selection, a find's matches, which rows changed), the grid it fits with its cell in pixels, and what the person does in it (keys, text, the pointer, the wheel, focus, a paste, a find step), the link at a cell, and what the program asked of the window (its copy, its bell), which the window takes on each paint and decides on (`panel::copy_where`, the bell by the rule a finished command's notice keeps). The terminal implements `Surface`; the window draws and acts through it, so neither names the other.
- **`served.rs`** serves a project's files on the loopback so a path opens as a site, in Chrome.
- **`wire.rs`** is the protocol: JSON-RPC 2.0, one message per line, `initialize` first. A response may
  announce bytes (`binary: {length, mime}`) that follow its line, written with it as one unit
  (`wire/pipe.rs`: a connection's one writer thread and its bounded queue). The methods
  (`server/api.rs`, one table that the dispatch, `api/describe` and every adapter read: name, summary,
  params as JSON Schema, whether it is work): `window/call`, `window/said`, `window/end`,
  `window/present`, `comment/ack`, `events/subscribe`, `events/unsubscribe`, `api/describe` (every
  method, the events, and the window tool's description and schema), `ping`, `app/status`,
  `app/quit`. Work runs on a thread of its own (answers come by id), a request with an
  `idempotencyKey` is done once (`server/idem.rs`, kept server-wide: the retry arrives on a new
  connection), a panic is that request's error. Only the user's own processes are served, and a client talks only to its
  user's own server (the peer's uid, `wire/peer.rs`). The server notifies by subscription (`server/hub.rs`): `comment/added` (kept by the
  desk until acknowledged, and told again on every subscribe), `tab/changed`, `tab/closed`,
  `board/changed`, `app/quitting`.
  `client.rs` and `client/link.rs` are the other end: `client::ask` is the request an app
  opened while another runs makes of it (`window/present`), with the caller
  (`client/params.rs`). It never starts the app: when nothing listens there is no app.
  `apps/desktop/scripts/api.mjs` is a script's client: one method, its answer's text.
- **`agent.rs`, `agent/`** are what an agent in the app's chat is served to control the window,
  an MCP server on the loopback ([docs/agent-mcp.md](docs/agent-mcp.md)): the protocol with no
  I/O (`protocol.rs`, over the two eras of `era.rs`: a host that opens with `initialize` from
  one that names its revision in every request), whose tools are a port (`Toolbox`); the grants
  a chat holds by its token (`grants.rs`); and the door (`http.rs`: POST `/mcp` only, a Bearer
  token, a request with an `Origin` refused). It depends on nothing of the crate.
  `server/agents.rs` implements the one tool over the desk (`window`) and the grants a
  chat's tab is given (`desk/agents.rs`, the port `desk::Agents`; `kind::Tab::agent_access`),
  which its page hands to every session it opens. The person's Agent access (Settings, Agents;
  `browser/settings_access.rs`, on by default) is read at each use: off, a new chat is given no
  grant and every call is refused, saying why; on again, the grants given still work.
- **`short.rs`, `short/`** are the short steps (`click e12`, `wait Saved`): one table of verbs,
  each one `window` action, which builds a step's JSON (`build.rs`) and is printed as the
  guide's `commands` topic; `words.rs` splits a step written as a string as a shell does, with
  no substitution. It uses nothing of the crate: the desk reads a step given as a string through
  it (`desk/steps.rs`).
- **`start.rs`, `start/app.rs`** are the program's start: however it is started it is the app,
  the server with its window brought to the person at once. One opened while this build's runs
  asks that one for its window over the socket and ends; one of another build is stopped and
  replaced. `apps/desktop/scripts/bundle-macos.sh` builds the bundle (Info.plist, icon and
  entitlements in `apps/desktop/packaging/macos`);
  `apps/desktop/scripts/dmg.sh` makes the release files from it, the disk image and the zip (notarized with
  `--notarize`, as the release workflow does). The app is for Apple Silicon only.
- **`kind.rs`** is the port of a kind of tab that draws itself: a page of its own in a panel,
  painted by frames, acted on by `window` calls and by what the person does in its page. A kind
  says all the window and the desk need of it in one description (`About`: its name, the letter
  of its keys, its picture, its shortcut, the tool's fields and guide) and answers through one
  trait (`Kind`). The kinds are listed once (`KINDS` in `start.rs`): the app opens them as it
  starts, and the guide reads what each says of itself without opening it; the strip, the "+"
  menu, the shortcut table, the tool's schema, the ledger (`Kind::Made`) and `desk/made.rs`
  (a project's one tab of each kind: its key, its pane, its panel, a thread for what its page
  posts) read that list and name no kind. A kind hears its tab closed (`Kind::closed`), and
  says whether its tab is a session's companion (`Kind::companion`: the chat, on the right of
  the centre stack), which the desk's work sessions and the window's layout read instead of a
  name. A new kind is a module that implements `Kind` and one line in the list.
- **`acp.rs`, `acp/`** are the chat: a kind of tab (`kind`), whose page is the chat the VS Code
  extension draws too (`packages/ui`, its store and mount in `packages/ui/src/page`), in the
  window's look: `apps/desktop/ui/chat/style/tokens.css` sets the ui's `--lx-*` tokens from
  `frame.css`'s, and the build puts the ui's sheet with its icon font inside into `acp/ui.css`.
  Under it runs the shared client: the sans-I/O core (`packages/core`) on the runtime's loop,
  effects and daemon link (`packages/runtime`), typed by `@localix-ai/localixd-sdk`. What is the
  app's own is in `apps/desktop/ui/chat/host/`: `frames.ts` makes the window's link frames the
  SDK's `Transport` (`link.ts`) and the core's events, `client.ts` runs the loop with the app's
  ports (the core's view goes to the page's store; the chat a tab shows is kept with `keep`),
  `intents.ts` answers the intents the runtime leaves to a host (a message's chips read as it
  goes, the `@` list from the window's sources and localixd's search of the project, built and
  ordered by the runtime's rows as the editor's is (`mentions.ts`), written paths linked, a file
  opened), and `window.ts` is the window's side of it (its asks by id and
  what it tells unasked), and `files.ts` reads and writes the project's files through localixd
  (`files/read`, and `files/write` on the hash it read, so an undo never overwrites a later
  edit). What a host can do is in the view model, not in the ui: the runtime's `hostAbilities`
  reads the intents a host answers, the ports it has to show a result (`diff`, `changes`) and the
  context it can read (an optional intent left out is answered by nothing, a reader left out is
  a kind it cannot attach), and the host adds its own keys and drop hint (`HostView`, the view op
  `host`); the ui draws a button, a menu entry or a row only when `useCan` says the host does it
  (`packages/ui/src/abilities.tsx`). The app shows a change in its Changes tab (`compare.ts`,
  its `diff` and `changes` ports) and answers few optional intents, so its chat has Open diff
  and Review all but no Fix, editor, insert or favourites, and no keys. The Git chips over the composer are the ui's (`dock/git-chips.tsx`), drawn from
  `WorkspaceView.git`, which each host reads its own way (the app from its Git snapshot through
  the window's `sources` frame, with the branches its menu lists; the editor from its Git
  extension's API), and they ask the host's own picker (`branch.pick`: the window's menu over
  the chip, the editor's branch picker) and Git view (`changes.show`). New Chat and Chat History
  go into the ui's corner slot
  (`packages/ui/src/slots.tsx`, `chat/corner.tsx`; the editor puts them in its view's title
  bar). The page is loaded from a string, so it is no secure context: a copy goes
  through the window (`copy`, the system's pasteboard), and a prompt's key is made from random
  bytes where `crypto.randomUUID` is missing (`packages/ui/src/lib/prompt-key.ts`).
  `entry.tsx` alone uses the native page kit. Each tab has its own
  `localixd acp` child in its project (`acp/pipe.rs`): only JSON crosses, one message a line,
  checked once and passed as written. A reader thread reads bytes (what is no text is replaced,
  a line past 16 MiB dropped) and hands every message one read brought to the page in one
  call; a writer thread takes the page's messages from a bounded queue, so no sender waits on
  localixd. Which localixd a link starts is the updater's (`update::Daemon`), asked as each
  link starts on the link's own thread; while it installs one the page is told `installing`,
  and a failure is `failed` with `missing`, the reason and the command for a terminal. The child ends as its output ends, as its tab loads again (a new link takes its
  place) and as its tab closes. Links are numbered as they begin and every frame names its
  link, so the page drops what an ended one says late.
  The page's own asks, a JSON object with an `llx` field, are the window's and never reach
  localixd (`acp/asks.rs`): `open` (a file at its line and column, a folder in the side's
  Files view, through `kind::Tab::open_at`), `exists` (which paths an answer names are on
  the disk, read on a thread of its own), `context` (what a source the person attached holds
  as the message goes, `kind::Tab::gather` on a thread of its own: the project's changes or
  a commit through `git/gather.rs`, the session's terminal's last lines, a card of the
  project's board whole) and `show` (what a source's chip leads to, `kind::Tab::show`: the
  side's Git view through the strip's `side git` click, `deck_side.rs`, the session's
  terminal, or the project's board). The sources are
  `kind::Source` (`kind/sources.rs`). After `begun` the tab says it is ready
  (`kind::Tab::ready`), and the desk tells it, through `Kind::told`, what a session's
  companion shows beside its conversation: the pictures of files (`browser/file_icons.rs`'s
  one table), the file in sight in its session with what the editor's page says is selected
  in it, the sources it can attach (the project's uncommitted count and newest commits, the
  session's terminal by its title: `desk/chat_sources.rs`; the board's cards and the one its
  page shows: `desk/board_sight.rs`), and files let go over its page (a
  Files entry, or the Finder's through the panel's drop handler). `desk/chat_context.rs`
  keeps each chat told as these change: a consumer of the feed for the layout, the ledger's
  titles and the boards, the board's page for the card it shows, the file's tab for its
  selection, the project's Git worker for its
  snapshots; no timer. `desk/made_tab.rs` is a kind's tab as the kind sees it.
  Rust embeds the generated bundle by its CSP hash, with no network or Bun at runtime.
- **`apps/desktop/ui/shells/`** generates the initial markup for the app's remaining WebViews.
  Strip, Settings, and Store mount React components where those components own the DOM;
  window gestures, the shortcut recorder, and editor adapters keep their native messages.
  The frame shares one compiled, prefixed Tailwind stylesheet without a global reset.
- **`catalog.rs`, `catalog/`** are the Store. `model.rs` is its vocabulary, which names no
  source and no agent (`Listing`, `Recipe`, `Need`, `Plan`). A `Source` (`source.rs`,
  `source/`) reads one place listings come from into batches, resuming from the mark it left;
  the `Index` (`index.rs`, `index/`) keeps them in a SQLite file of its own with full-text
  search, a derived file that is rebuilt rather than migrated; a `Target` (`target.rs`,
  `target/`) puts a listing into one agent through the places and programs `agents` knows, says
  what it would do first (`plan`), and reads files only to say what is installed (`has`).
  `archive.rs` fetches and unpacks a repository's archive, refusing what would leave its
  folder. `kind.rs` and `kind/` are the Store's tab over these ports (`person.rs` what the
  person does in the page, `agent.rs` the tool's `store` field, `work.rs` what takes time, on
  threads of its own); `installed.rs` is its note of what it installed, set right against the
  agents' files. An install, a source added and a source removed are asked in the window's
  own dialog (`kind::Tab::ask`, `asking.rs`) and done only on the person's yes, an agent's
  install among them. A new source or a new agent is one file behind its port.
- **`page.rs`, `page/kit.ts`** are what the app's own pages share, whatever draws them: the
  script each page runs before its own (what it posts to the app, how it builds an element
  and a line glyph, the system's menu and the pick handed back), joined to the page's script
  so the two run under one hash, and how a title and data are put into a page so that neither
  is read as markup or script. The board and the Store use the kit; a test
  fails when one of them defines again what it gives. `page/across.js` is the one row that
  scrolls sideways (the window's row of documents, the Store's tabs, categories and facts).
  `page/find.html` and `page/find.js` are the one find row, its markup and its words and keys,
  which the browser's toolbar takes.
- **`fetch.rs`, `fetch/`** fetch over the network with the system's `curl` (HTTPS only, a size
  cap, a deadline, an ETag for what has not changed) and unpack archives; the updater and the
  Store both use it.
- **`update.rs`, `update/`** keep the app up to date. `Updater` is the one owner of how far an
  update is (`Stage`: idle, checking, fetching, ready, failed); Settings, the Event Center (`desk/center/updates.rs`) and the
  app menu read it and ask it, each following its changes, and none keeps a copy. `release.rs` reads the latest release and
  its checksums, `crate::fetch` fetches it, `install.rs` holds the
  archive to its checksum and, on macOS, the app in it to the signing team and the notarization,
  then swaps it with the app in place (the old one moved aside, back if the swap fails);
  `place.rs` says where the app is and starts it again once this process ended. Only an app
  installed from a release is replaced. The restart itself is the desk's (`lifecycle.rs`), as a
  quit is: it asks first when programs run. `localixd.rs` (`Daemon`) is the one owner of which
  localixd the chats use: `localixd/find.rs` looks for it (`LOCALIX_CODE_LOCALIXD`, the login shell's
  PATH, `~/.local/bin`, the newest `~/.localixd/bin/localixd-<version>`; a copy older than the
  one the chat needs passed over, its `--version` read once per file and modification time),
  and `localixd/fetched.rs` installs a release as localixd's own install.sh does (the checksums'
  SSH signature held to the release key by the system's `ssh-keygen`, the executable to its
  checksum, `--version` run, moved whole into `~/.localixd/bin`, one copy before kept), with
  this module's fetch and checksum. It installs when a chat finds none (one install at a time,
  shared), and the app's check (`check_now`, at its moments and under its setting) brings a
  copy in `~/.localixd/bin` up to date; a copy elsewhere is the person's and never changed.
- **`account.rs`** is the person's account as the system keeps it: the shell they log in with,
  from `SHELL` when the app was given one, else from the user database. A terminal and the login
  shell `agents` asks both open this one, so an app started with a bare environment (the Finder,
  `open` under `env -i`) still opens the person's own shell.
- **`agents.rs`, `agents/`** are what the app knows of the person's own setup for their coding
  agents, which the Store installs into on the person's yes and the window looks for agents by:
  their login shell's PATH and the variables that move an agent's folder, a program of theirs
  run within a deadline and stopped past it (`shell.rs`), and where each agent keeps its
  configuration and how a file of it is read (JSON with comments, a TOML table's values) and
  written whole (`config.rs`). It writes nothing by itself. `setup.rs` is only the name
  `catalog/target/` still imports it by.
- **`browser/alerts.rs`, `browser/alerts_macos.rs`** say what waits for the person outside the
  Event Center's list, read from that list and never a source of their own: which tabs wait (the
  strip's dot and second line), and, on macOS in the app's bundle, a silent notice for each new
  thing while the person is in another app, taken back when it no longer waits, and the Dock's
  count. `alerts.rs` decides; `alerts_macos.rs` only carries it out.
- **`browser/fronts.rs`** keeps the agent in front in each terminal (`terminal/foreground.rs`:
  the terminal's foreground process, by the name it was started as, read when another group
  comes in front), which the side marks it by.
- **`desk/chat_tips.rs`** is what the app offers the person over every chat's composer, as a tip
  the chat says before its own while it stands: any part of the desk offers one and takes it
  back (today Localix Code for Chrome, from the first time an agent's page found no Chrome).
  The window has no bar of offers: news and work in progress are the Event Center's.
- **`browser/dialog.rs`** is the window's dialog: the one look of everything the app asks or
  announces in its window (a question). It holds what a dialog says (two
  buttons, or three for a question that offers a second act, answered as one of `Answer`'s
  three) and the dialogs up, one shown at a time; the strip's page draws it over the whole window
  (`apps/desktop/ui/shells/dialog.tsx`, `dialog.css`), and `host_dialog.rs` asks, announces and carries the answer back.
  A new dialog is a `Dialog` asked there, never a page's own markup. With the window away a
  question is the system's alert (`appkit/sheet.rs`).
- **`paths.rs`** is where the server lives: its lock and socket at one fixed place per user
  (`localix-code-<uid>` in the user's temporary directory), its files in the home (`LOCALIX_CODE_HOME`, which
  moves nothing else). A test build (feature `test-server`, turned on only by the crate's own dev-dependency)
  takes the place from `LOCALIX_CODE_TEST_DIR` and never opens a window; `harness.rs` is its test support.

## Rules

- Synchronous code: threads where needed, every thread named and started with `thread::Builder`; no
  async runtime.
- A panic is a bug, and one request's panic is that request's failure, never the server's end
  (`catch_unwind` around each request; release builds unwind). No `unwrap`/`expect`/`panic!` in working
  code; the lints in `apps/desktop/Cargo.toml` are hard and an exception is an `#[expect]` with its reason.
- State shared across threads is a `Mutex` or an atomic. A guard is never held across a send, a wait
  for the window, or a callback.
- The server starts only for a call that needs it. Ending tabs and fetching comments never start it.
- One mechanism, never copies: a method is a row of `server/api.rs`, an act of the person's a
  `Heard`, a shortcut a row of `shortcuts.rs` that the menu bar, Settings and the strip all read; an
  adapter holds no list of its own.
- Every file opens with a `//!` that says what it is, and holds at most 300 lines of working code.
- Unit tests sit beside the code (`x.rs` ends with `#[path = "x_tests.rs"] mod tests;`). Tests that
  open a real window run only with `LOCALIX_CODE_DISPLAY_TESTS=1`; `apps/desktop/tests/server.rs` drives the binary
  against an app of its own with no window (a test build, in a directory of the test's own).
