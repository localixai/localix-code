<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo.svg">
    <img src="assets/logo-light.svg" width="72" height="72" alt="Localix Code">
  </picture>
</p>

<h1 align="center">Localix Code</h1>

<p align="center">
  <strong>The native workspace for many coding agents at once</strong>
</p>

<p align="center">
  Work sessions across all your projects: a chat with Claude Code, Codex or any ACP agent,<br>
  its terminals, files, pages and board, kept together and apart from the rest.<br>
  A native app for the Mac, and the same chat in VS Code, Cursor and Windsurf.
</p>

<p align="center">
  <a href="https://github.com/localixai/localix-code/actions/workflows/ci.yml"><img src="https://github.com/localixai/localix-code/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="https://github.com/localixai/localix-code/releases/latest"><img src="https://img.shields.io/github/v/release/localixai/localix-code?color=black&label=release" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-black" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/macOS%20%C2%B7%20Linux-black" alt="macOS and Linux">
  <a href="https://buymeacoffee.com/localix"><img src="https://img.shields.io/badge/Buy%20us%20a%20coffee-black?logo=buymeacoffee&logoColor=white" alt="Buy us a coffee"></a>
</p>

<p align="center">
  <a href="https://github.com/localixai/localix-code/releases/latest/download/Localix-Code-macos.dmg"><strong>Download for macOS</strong></a> ·
  <a href="#install">Install</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#localix-code-for-vs-code">VS Code extension</a> ·
  <a href="ARCHITECTURE.md">Architecture</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="https://code.localix.ai">code.localix.ai</a>
</p>

<p align="center">
  <img src="assets/window-dark.png" width="860" alt="A Localix Code window on a shop's project: the project's files on the left, cart.ts open in the centre beside its test and the other sources, and on the right a chat in which Claude Code searched the code, read three files, edited two and ran the tests, with the two changed files and their lines under its answer">
</p>

## One chat, in the app and in the editor

- **The app** (macOS 13+ on Apple Silicon, or Linux): work sessions across your projects, each
  with its chat, terminals, files, pages, board and Git, in one native window.
- **The extension** ([Localix Code for VS Code](#localix-code-for-vs-code), for VS Code, Cursor,
  Windsurf and the other editors built on it): the same chat beside your code, with nothing else
  to install.

Both draw one chat on one client: the transcript and its tool steps, the agent's questions,
subagents, the plan, the queue, `@` context and the changes a turn made look and behave the same
in both, and a fix to one is a fix to both. Under both is [localixd](https://localixd.localix.ai),
the daemon on your machine that runs the agents, so every chat it knows is in each one's history.

## Many tasks at once

Each task gets a work session: a chat with an agent on the right, and in the centre its
terminals, the files and pages it opens, and its cards on the board. What one session opens stays
in it, so several agents work side by side, in one project or across many, while you move
between them with ⌘1–9 or the sessions list. Every session and every project comes back as you
left it, even after a restart.

Agents run as their makers ship them: in a chat, through localixd, which speaks ACP to Claude
Code, Codex, OpenCode and any agent of the ACP registry and sets up their adapters by itself; or
as the agent's own command line in a terminal of the session. The app has no model and no account
of its own: the agents are the ones you already run. It is one small native program, not a web
page in a frame, so a window with many sessions open stays light.

## The chat

⇧⌘K opens a chat beside the session with the agents you already have, through
[localixd](https://localixd.localix.ai).

- **It knows the session.** The file you look at, and the lines you select in it, go with the
  next message as a chip you can leave out. `@` adds the uncommitted changes, a commit, the
  session's terminal or any file and folder of the project; `/` lists the agent's commands.
- **You see the work.** The agent's plan, each run of tool steps folded to one line, its
  questions over the composer. Press the line for its steps: a command's output and how it
  ended, a file it read as code with its line numbers, an edit as its diff. A file or a line it
  names opens in the editor at that line.
- **One row under the message**: the agent and its model, the reasoning, the permission mode,
  and a ring for the context and the plan's limits.
- **Keep typing while it works.** Return queues the message; a queued one can be edited, removed
  or sent at once.
- **The project's chats** are under the clock, newest first.
- **A web link in an answer** asks where to open, in a tab beside the chat or in your browser, as
  a terminal's link does, unless Settings → Terminal → Open links chose one place.
- **⌘F finds in the conversation**: the window's find row above the chat, "3 of 12", every
  match lit, Return and ⇧Return to walk them; the count follows an answer as it streams in.

## In the window

- **Work sessions**: one per task, each with its own chat, terminals, files, pages and board
  filter. The side lists the sessions alone; ⌘1–9 switches, `+` starts one, a double-click
  renames it.
- **Chats with any agent**: Claude Code, Codex, OpenCode and any ACP agent through localixd, its
  models, reasoning and modes in one menu.
- **Terminals**: real shells on a PTY. An agent's command line running in one shows the agent's
  mark and its title, and after a restart offers to continue where it was.
- **Any CLI agent**: Claude Code, Codex, Gemini CLI, GitHub Copilot, OpenCode and Hermes find
  the window from the app's own terminals, with nothing installed into them.
- **A window agents can use**: an agent opens a page beside its terminal and clicks in it,
  drives a terminal, takes a screenshot, plans on the board and searches the Store, while you
  watch.
- **A browser**: real pages on the system WebView, at phone and tablet sizes, with comments you
  pin to an element and the agent hears.
- **A board**: the project's kanban. Hand a card to an agent, and it comes back to Review: only
  you accept.
- **A Store**: plugins, skills and MCP servers for Claude Code, Codex, Gemini CLI, GitHub Copilot
  and OpenCode; you are shown what an install writes and runs before it does.
- **Files and an editor**: the project's tree, live as an agent changes it, and its files in tabs.
- **Projects**: a project is a folder. Keep several open and move between them; each one's
  sessions, tabs, history and board are its own, and it opens as you left it, even after a
  restart.
- **One search for everything**: ⌘P, or the field in the bar's centre, finds the project's
  sessions, the commands with their keys, the projects and the agents to start, in a list under
  the field by type, each with its picture; Return opens the pick.
- **Native and local**: one small Rust program, no Electron, no account and no model inside;
  nothing listens on the network: commands come over a socket of your own user, and a page opened
  from disk is served on the loopback.

<details>
<summary>Each part in detail</summary>

- **Work sessions**: the title bar's **Create** menu starts a separate session (⌥⌘N),
  its chat alone (a terminal joins on its left when you ask for one), or adds content to the
  current session.
  As the window narrows, the sidebar gives way to its compact rail before the chat
  loses room for its controls.
  **Sessions**, **Files**, and **Git** each use the full sidebar; **Search Sessions** switches back to sessions.
  Git shows the branch, how far it is from its upstream, and the files in conflict, staged and
  changed, kept up to date as the disk changes. Stage, unstage or discard a file or a folder
  (discarded untracked files go to the Trash), commit or amend, undo the last commit, switch
  or create a branch, fetch, pull, push or publish; what cannot be undone is asked first, and
  a failure says Git's own words with a hint. Click a file for its comparison, one tab per
  file: numbered lines side by side (Inline when you choose it, kept for the next ones), each change
  block staged, unstaged or reverted on its own.
  A project folder that holds several repositories (a workspace of `api/`, `web/`, up to three
  folders down, never under `node_modules`, `target` or a hidden folder) shows one at a time:
  its name comes first in the Git band, and its menu lists each with its branch and how many
  files changed. The one shown is the one you picked (kept for the project), else the one the
  terminal you work in is in, else the first with changes. A repository inside another is not
  listed as an untracked folder of it, and a file's comparison is read in its own repository.
  Terminals and files start below their tabs; browser pages have their own toolbar there.
  The chat ends at its composer: model, reasoning and usage are in its own row.
  Open Chat (⇧⌘K) goes to the right-hand pane without adding another one. Closing a central
  tab leaves the rest of the session open.
- **Terminals**: real shells on a PTY, drawn natively. A coding agent running in one shows its
  mark and title. What a program asks its terminal to tell you (a notification: OSC 9, OSC 777) waits in the Event Center until you type in that terminal, and so does a command you typed that ran 30 seconds or more and finished while you were not looking ("Failed with 2 after 4m 12s"; Settings → Terminal → Finished commands). A terminal's screen is kept by a terminal core in the app (libghostty-vt), with its history, and the window draws it natively from that core, over its glass, in your theme and code font: a row is drawn again only when it shows something else, a terminal out of sight draws nothing, and its grid follows its pane. While you drag a divider between panes or the window's edge, each terminal keeps its text where it is and its program is told the new size once, as you let go. VoiceOver reads its lines and the new output as it comes. Agents read the same screen you see, and an agent's screenshot of a terminal is a picture the window draws of it. The app holds as many terminals as this Mac's memory and open-file limit allow (384 with 24 GB, never under 16), every project's counted and those you closed with a program still running: one more is not opened, and the Event Center says so quietly; no program that runs is ever ended to make room.
- **Agents**: Claude Code, Codex, Gemini CLI, GitHub Copilot, OpenCode and Hermes reach the window from its own terminals. They open pages and terminals, click by ref, plan on the board, and hear your comments; an Event Center tells you what waits for you. An agent that reports its state to its terminal (OSC 7501: Claude Code 2.1.295 and later, Codex), which every terminal of the app's answers that it reads, says there when it waits for you (an approval, a question, a sign-in) and when it failed: one line on its terminal, titled by the terminal with the agent's name beside its words, which stays in place until you type in that terminal and it goes on, however often it flips between working and waiting; a turn it finished is listed quietly until you type in its terminal, and while it works its tab's icon carries a still ring, with its share when it says how far. With its plugin, Claude Code also says when a long turn finished, with its last line. What waits also marks its tab with a dot and its words, counts on the Dock's icon, and, while you are in another app, comes as a silent macOS notice whose click shows the tab. A session that runs outside the window has no tab yet: its line's **Continue Here** (or its notice's click) continues it in a terminal of its project.
- **A browser**: real pages on the system WebView, with history, an address bar that knows the project's pages, phone and tablet sizes, comments you pin to an element, and ⌘F, which finds in the page: a row under the toolbar, "3 of 12", every match lit and the page left as it was. A page that never comes (a dev server that has stopped) says so in one line and keeps its address, so ⌘R tries it again.
- **A board**: the project's kanban (Backlog, Todo, Doing, Review, Done, Discarded), kept in the project as `.localix/board.json` for git.
- **A chat** with your coding agents (⇧⌘K), through [localixd](https://dl.localix.ai): use the
  corner's plus for a new conversation in the same pane and the clock for the project's chats,
  a menu of them newest first. Under the message, one row holds "+" (mention a
  file or use a command), the permission mode, the model with its reasoning, a tag for each
  setting that is on, the usage ring and Send; in a narrow pane it folds the tags, then the
  reasoning word, then the mode's name, and never wraps. The model (or ⌘. in the message, or a
  tag) opens its menu: the agents, each opening its models (another agent's in a new chat), the
  reasoning from least to most, then the agent's other settings; a pick applies at once, and
  typing jumps to an item by name. The ring shows the context in use, or the fullest plan window
  (orange near the limit, red at it), and opens the context, the last turn, this chat, the
  plan's windows and Compact Now when the agent offers it. What runs in the background of the
  chat (a subagent at work, a command left running, a watch) is a strip at the top of the
  composer, a line each, which opens its work or its steps. Unfold the agent's tool activity one step at a time, follow its plan, and
  answer its questions over the composer. Over it, two quiet pills say the project's branch
  (press it to switch branches or start one) and its uncommitted changes with the lines added
  and removed (press it for the Git view). A new chat starts with the lab's mark and what to
  start with: ask about the file in the editor, review the uncommitted changes (their chip in
  the field, with "Review these changes."), add context, commands, the chat history. A chat tab
  keeps its chat: after a reload or a restart it opens on the one it showed, and a new chat
  joins the history with its first message (New Conversation on a chat not sent to yet only
  takes the field, so no empty chat piles up). Type `/`
  for agent commands and `@` for context: first the uncommitted changes, the session's
  terminal and the project's commits (a level of their own), then project files and folders,
  with their pictures: → or Return opens a folder or the commits in place, with crumbs back
  up, and what you pick becomes a chip over the message. Return while the agent works queues the message: queued ones can be edited, removed
  or sent now, and go in order as each turn ends; Stop (or Escape on an empty draft) stops the
  turn and pauses the queue.
  The chat knows its session: the file in sight in the session's centre, with the lines you
  select in it (told a moment after you stop), the project's uncommitted changes, its newest
  commits and the session's terminal, all kept current as they change. That file, or your
  selection, goes with the next message as a chip you can leave out with its eye. Files,
  folders and lines go to the agent as references (a selection with its text, a picture as
  itself); the changes (a diff and the untracked files), a commit (`git show`) and the
  terminal (its last 300 lines) are read as the message goes, each up to 200 KB, and sent with
  their text. A sent message, and one read back when a chat opens, shows them as chips; a
  press on the changes or a commit shows the Git view, on the terminal brings it in front. A
  file, a line or a folder the agent names in its answer, or a tool touched, is a link once
  the app has found it on disk: it opens in an editor tab at that line and column, a folder in
  the Files view. Drag an entry from Files over the chat, or files and pictures from the
  Finder, to give it them.
  The chat uses the first localixd 0.1.0 or later it finds: `LLXCODE_LOCALIXD`, the program
  chosen in Settings → localixd, your login shell's `PATH`, `~/.local/bin`, then
  `~/.localixd/bin`. Settings → localixd shows which one, its version and path, and the agents it
  can run here with what each needs. While localixd sets up your agents' adapters, a chat that
  has none yet shows each step and starts by itself once one is ready. Where there is none, opening a chat
  installs the latest release there as its own installer does (its signature checked against
  the release key, the file against its checksum), showing "Installing localixd…" meanwhile; if
  that fails, the chat says why, with Retry and the command to run in a terminal
  (`curl -fsSL https://dl.localix.ai/install.sh | sh`). Nothing else of yours is written.
  Every chat shares localixd's one daemon. A copy in `~/.localixd/bin` is started through a
  link (`~/.localixd/bin/localixd`, or the installer's in `~/.local/bin`), so when an update
  points it at a new version the daemon finishes the turns in flight and steps down, and the
  chat links again by itself and opens the conversation it had. A chat opening also looks for a
  newer localixd, at most once an hour, when Settings → Updates makes updates for you.
- **A Store**: plugins, skills and MCP servers for your coding agents in one searchable list (⇧⌘S). Pick one and install it into Claude Code, Codex, Gemini CLI, GitHub Copilot or OpenCode; before anything is written or run you are shown exactly what it would do.
- **Files**: the project's tree in the sidebar's Files view. A folder is read when you open it and heard from the system (FSEvents, inotify) while it is in sight, so what an agent or you create, rename or delete shows as it happens, with nothing running while nothing changes. The folders you left open stay open. The file the tab you look at shows is picked in the tree, the folders above it opened and its row scrolled into view. A double click or Return opens a file in a tab; its menu also offers **Open as Page** for HTML, **Open as Text** for SVG, **Open in Default App**, a terminal in a folder, and its path to copy. The menu makes a file or a folder, names an entry anew (F2) and moves it to the Trash (⌘⌫), the name written in the row itself. Drag an entry into another folder to move it, out over a terminal to type its path there, or over a chat to give it the chat; nothing is ever written over, and what is refused is said under the entry.
- **An editor**: a file picked in the tree opens in a tab on the right of what you look at, the next one in its place. Syntax colours for the common languages, a script with no ending coloured by the program its first line names (`#!/bin/sh`); ⌘S saves the file as the disk wrote it (its line ends kept). A Markdown file opens drawn as a document, by [flowdown](https://flowdown.dev): the button in its corner, or ⇧⌘V, turns to its text and back, a link to another file of the project opens that file, and a picture is shown as its words, since the page loads nothing. A file changed on disk is followed while you have not edited it; where both changed, a save writes nothing and says so. What you left unsaved is kept with the file, past the tab and the app. Text up to 2 MB; a picture (SVG too), a film, a sound or a PDF opens as a page that shows or plays it, and what no page shows (an archive, a program) says so in one line.
- **Projects**: a project is a folder. Its tabs, history, board and events are its own, and it opens as you left it, even after a restart.
- **Windows your way**: Split View, several windows (⌘N), tabs torn off into their own window, a side that shuts to a rail, every shortcut yours to change.
- **Native and local**: one small Rust program, no Electron, no account and no model inside; nothing listens on the network: commands come over a socket of your own user, and a page opened from disk is served on the loopback.

</details>

## Install

**macOS 13+ on Apple Silicon**, or Linux with WebKitGTK. The app is all there is to install: it
holds the window and what connects your agents to it (the `llxcode` command, its MCP server and
the Claude Code plugin), and hands them to the agents in its own terminals. Nothing is written
into an agent's settings or your home.

```sh
curl -fsSL https://raw.githubusercontent.com/localixai/localix-code/main/install.sh | sh
```

On macOS that is **Localix Code.app** in `~/Applications`; or take
[`Localix-Code-macos.dmg`](https://github.com/localixai/localix-code/releases/latest/download/Localix-Code-macos.dmg),
open it and drag the app to Applications (it is signed and notarized by Apple). It is a regular
Mac app: Dock icon, menu bar, ⌘Q. Opened, it brings the window to you: what the project had
open, or, with nothing left open, New Page, New Terminal, Board and Open Folder… with their
keys, and under them the mark of each coding agent you have installed, which starts it in a
terminal (no terminal opens unasked).

Your agents reach the app only in its own terminals, and find it there with nothing installed;
outside Localix Code they are as you set them. `llxcode` is on the
`PATH` there (the app's own program, kept first even after your profile sets a `PATH`), and
`llxcode guide` prints how to use the window tool, a topic at a time (`llxcode guide commands`,
`pages`, `terminals`, `panes`, `board`, `files`, `person`, `store`; through MCP, the tool's
`guide` action); the window tool's description, the Claude Code plugin's short skills and
`llxcode window --help` all lead there. Each action is also a short command, and `+` joins
several into one call: `llxcode open localhost:3000 + click "Create account" + wait Welcome`
opens a page, clicks a button by its name and checks the result in one call; the first step
that fails or misses stops the rest and the command exits 1. Claude Code 2.1.280 and later loads the
plugin from the app's copy of it (`CLAUDE_CODE_PLUGIN_DIRS`; the comments mod needs 2.1.287),
unless your organization's managed settings turn plugin folders off. OpenCode gets the window
tool as an MCP server from a settings file of the app's that its own variable names
(`OPENCODE_CONFIG`), merged with yours by name; one you set yourself is left as it is. Codex,
Gemini CLI, GitHub Copilot and Hermes find `llxcode` on the `PATH` (Gemini CLI reads an extra
settings file only when root owns it, so the app sets none). When Claude Code asks for a
permission in a terminal of the app, the request also waits in the Event Center with Allow,
Always and Deny (`llxcode hook permission`, from the plugin); the terminal's own dialog stays
open, and whichever answers first wins. Only the terminal the hook runs in can hold its
request (inside tmux, where that is not known, the terminal's dialog alone asks). Each terminal also says which it is: `LLXCODE_PANE` (`t3`) and
`LLXCODE_PANE_PROJECT` (its project's folder), so a call from inside tmux there still lands
beside its terminal and in its project; and `LLXCODE_PROGRAM_STATUS=1`, that it reads what a
program reports of its state (OSC 7501), which the Claude Code plugin trusts only outside tmux
and screen (whose own terminal hears the report).

<details>
<summary>More install options</summary>

- The script checks `SHA256SUMS` before it writes anything; `LLXCODE_VERSION=0.1.0` picks another release.
- **Updates**: an app installed from a release updates itself. It downloads a newer release while you work, checks it as the script does (the checksum, and on macOS the Developer ID signature and the notarization), and installs it when you choose Restart to Update. A version that is ready is announced once, in a dialog that names both versions and lists what is new; Later puts it off, and its row under the toolbar comes back another day. Settings → Updates shows how far it is and can turn the looking off; a build from source is updated the way it was made. The same check keeps localixd up to date when the chats use a copy in `~/.localixd/bin` (installed by the app or by localixd's installer): a newer release is installed beside the old one, and `~/.local/bin/localixd` follows it where it links there. A chat already open keeps its localixd until it connects again. A localixd you put elsewhere is never changed. Settings → Updates says which localixd the chats use, and when its update failed, why.
- **From Localix Terminal**: the app was called Localix Terminal (command `llxterm`) until this release. An app that updates itself takes the new name on its first start, and the project's data (`~/.local/share/llxterm`, its database included) and settings (`~/.config/llxterm`) are renamed `llxcode`, with everything in them; a Localix Terminal still running is stopped first. The command is `llxcode`, with no alias for the old name, and the variables are `LLXCODE_*` (`LLXTERM_*` are not read). An app installed beside the old one by the script or the disk image does the same on its first start; remove the old app by hand.
- **Linux**: the program goes to `~/.local/share/llxcode`; `~/.local/share/llxcode/llxcode open` opens the app. Pages need WebKitGTK 4.1 and GTK 3 (`sudo apt install libwebkit2gtk-4.1-0 libgtk-3-0`), glibc 2.35+ (Ubuntu 22.04+), and a display (X or Wayland). Without one, terminals still work. Terminals are drawn with Pango and Cairo, which GTK brings; a screen reader is told a terminal is one, not yet its text.
- **The app from source** (macOS): `cargo build --release && apps/desktop/scripts/bundle-macos.sh` makes `target/release/bundle/macos/Localix Code.app`, signed ad hoc for this Mac.
- **From source**, Rust 1.96+ (on Linux also `libwebkit2gtk-4.1-dev`, `libgtk-3-dev` and Zig 0.17, which builds the terminal core: `apps/desktop/scripts/install-zig.sh` installs the pinned one):

  ```sh
  cargo install --locked --git https://github.com/localixai/localix-code && llxcode open
  ```

</details>

## Quick start

1. **Open a project.** Open Localix Code and pick the project's folder with Open Folder…
   (⌘O). A project opens as you left it: its terminals, pages and board.
2. **Start your agent.** The empty window offers the coding agents you have installed: click
   one and it starts in a terminal of the project, already connected to the window. Or open a
   terminal (⌥⌘T) and run it as you always do.
3. **Ask for something you can see.** "Open the shop page and add an item to the cart": the page
   opens on the right of the agent's terminal, and you watch it click through.
4. **Point at what is wrong.** On the page press ⇧⌘C, pick the element, say what is wrong and
   send it with ⌘↩. The agent hears your words about that element.
5. **Plan on the board.** ⇧⌘B opens the project's board. The agent puts a task's parts on
   cards and hands each in to Review; you accept it or send it back with what is wrong. ▶ on a
   Todo card runs it by one of your agents, in a terminal of its own. The board is a pane of the
   work session you open it from, never a tab of its own, and shows that session's cards (a
   button in its bar shows them all).

What waits for you (a question, a card in Review, a program that ended) is under the Event
Center's bell (⇧⌘E).

Agents work the window through one tool, `window`, which the app hands to each of them in its terminals.

<details>
<summary>What an agent can do in the window</summary>

- **Pages.** It opens a page beside its terminal: a dev server, a file of the project served as a site, or any address. It reads the page as an outline in which each control has a ref, and clicks, fills and picks options by those refs, never by where they are on the screen; it waits for the text that says something worked. A script it runs in the page returns a value, cheaper and surer than a picture; a screenshot is for how it looks. It can frame the page as a phone or a tablet.
- **What the page said.** A dialog and how it was answered (a page's `confirm` and `prompt` get Cancel unless the agent said to accept), a toast that came and went, a field that refused what was typed: each comes back with the page. A field the page refused reads `[invalid: why]`. An action waits up to 2 s for the requests it started.
- **Terminals.** It opens a terminal of the project for a program it must drive: a REPL, an installer's questions, another agent. It types into it and waits for the answer; in your shell the wait ends with the command and says its exit code. A wait on a password prompt ends at once and says so. It reads the screen as you see it: a box a program draws with line characters as its lines, a wide character once, the lines wrapped again after a resize, and a frame a program is still drawing as the one it showed before.
- **The board and the Store.** It plans on the project's board and hands its cards in for your review, and it searches the Store; what it asks to install is shown to you first.
- **You.** It can ask you, under the Event Center's bell, for what only you can do: sign in, a code from your phone, a decision. What you send from the window (a comment pinned to an element, what you do on the board) reaches it with its next step; Claude Code hears it at once.
- **Beside a pane.** It can open a terminal on the right of or under a pane of the project (`beside`, `side`), or a page or a file among that tab's documents, and your focus and the tab you look at stay as they are; `list` says which tab each of its panes is in and what lies beside it, and `show` with `zoom` fills a tab with one pane and back. Dividers and the keys between panes stay yours.
- **Its tabs.** What it opens belongs to the project it works in, and it closes them when it is done; Claude Code's close when its session ends.

</details>

<details>
<summary>How the board and the Store behave</summary>

**The board.** A project's board is kept in the app's database (`~/.local/share/llxcode/llxcode.sqlite`), so it outlives the app and every session reads the same one, and is written out to `.localix/board.json` in the project after each change, for git and for the plugin to read. A board kept in that file by an earlier version is taken in the first time it opens. A card is taken into Doing, handed in with a note of what was done, and accepted by the person into Done; the person can also drag cards, comment, edit, or send a card back to the top of Todo with what is wrong. The board is shared by the project but shown inside a work session: ⇧⌘B (or an agent's `open` of the board) puts its one pane in the session you are in, and opening it from another session moves it there. Each card remembers the session it was added or taken in, and the board shows only that session's cards until you press its filter button (This Session Only), which puts every card back; the filter is on again each time the board comes into a session. A card waiting in Backlog or Todo can be run by one of your agents (▶ on a Todo card or on the open card, or Run With in its menu): the card goes to Doing as the agent's (`codex-c3`), and the agent starts in a terminal of the project on a first prompt that names its card and how to hand it in. A session in that terminal is that worker: it acts on the board under its name without passing it, and what you say of its card is told to it alone while its terminal runs. What the person does reaches the agent as comments do, gathered into one note once they pause. Each worker (the main agent, or one of its subagents) has at most one card in Doing, a limit the person can raise, and acts only on its own cards. A card handed in goes to Review as it is: only the person accepts.

**The Store.** One tab in a project lists what others published for coding agents: the plugins of the Claude Code and Codex marketplaces, Agent Skills, and the servers of the MCP Registry. The list is read from its sources when the Store is opened and at most once an hour after (the round arrow reads it now), kept in an index of its own (`~/.local/share/llxcode/catalog.sqlite`) and searched there as you type, so a search never leaves your Mac. A listing shows each agent you have and where it stands with it: Install, Update when a newer one is listed, Remove. An install first says what it would do, the file it writes or the command it runs, and asks for what the listing needs (a key, a token), which goes only into that agent's own configuration. A skill is copied to where the agent reads skills; an MCP server becomes an entry in the agent's list of servers; a plugin is installed by the agent's own program. The Store only removes what it put there. An agent can search and read the Store, and what it asks to install is shown to you the same way: nothing is installed on an agent's word.

</details>

<details>
<summary>The window: tabs, shortcuts and settings</summary>

The bar is one compact row, as crumbs beside the window's buttons: the project and work session at the leading edge. The project's crumb lists **Open Folder…** (⌘O), every project you used (a dot: an agent did something there), and **Close Project** (⌃⌘W); ⌃⌘P opens it. Open Folder… and the question before quitting with programs still running come down from the window as a sheet, and the pages and agents go on while it waits; with the window put away, they are an alert of their own. The work-session crumb switches sessions without listing their individual panes. At the trailing edge, Create adds a work session, or to the session in sight a terminal, a page, its chat, the Store or an agent's terminal; More holds Chat, Board and window history. The Event Center (⇧⌘E) has its own button when there is room. A page has its own toolbar over it: back, forward, reload, the address field, its size and comments. A project you come back to opens as you left it: its pages, a shell in each of its terminals' folders with the last screen above, its board. A coding agent that ran in one of those terminals goes on there: a dimmed line says "Resumed Claude Code session" (with "permissions skipped" when you had skipped them), and the command that resumes that same session is typed into the shell (Claude Code, Codex, GitHub Copilot, OpenCode; never a prompt, a one-shot run or Codex's sandbox bypass), only into the shell itself at a prompt you have not typed at, with nothing running. One that does not resume is tried once more, then waits in the Event Center with Retry; one whose session is not known, or whose shell was busy, waits there with Continue. The terminal offers the same beside its prompt, in dim words ("Retry Claude Code", "Continue Claude Code") that go as you type there; a click on them is the Event Center's click, and either takes both away. Your click types it once the shell is in front with nothing running, even in a shell that marks no prompt (fish, tmux); a second click starts nothing more. An agent that ends well at once, or one you start there yourself, takes the line away. Settings → Terminal → Resume agents turns it off. The window shows one project's tabs only: one with nothing open shows no tab, never another's, and what you type goes to the project you are in. Its history (⌘Y) lists its own closed tabs, and the address field suggests its own pages. Every tab is a work session, so the column lists work sessions and nothing else: an agent you start from the window, a session you continue from the Event Center, the Store and a file you open join the session in sight (or start one where there is none), what an agent outside the window opens goes into a session of its own and never into the one you look at, and the tabs a run before left become work sessions as the app opens. The project's work sessions are a column on the left (drag its edge to resize, drag a tab to reorder, ⌃⌘S shuts it to a rail). **Split View** (⇧⌘\, a tab's menu, or a tab dragged from the column onto the pages) makes one tab of several panes: the tab shown and the next of the project's side by side, or the tab dragged beside the pane you let it go over (on its left or its right by the half you hold it over, above or below near its upper or lower edge), where it stands while you carry it, the panes making room; a tab of panes side by side and one above the other is drawn as its tree is kept, every pane in its place. **Split Right** (⌘D) and **Split Down** (⇧⌘D) open a new terminal beside the pane in use, in the folder its shell is in (beside a page or a file: the project's), and it takes the keys; "+" → Split Right with… or Split Down with… starts an agent there instead. A split that would leave a pane too narrow is greyed in the menu. A session takes more terminals this way, and the tab keeps one row of documents for all of them, listed in the column by its terminal in use. Its panes are listed in the column as one row: a click in a pane makes it the one in use (it has the toolbar and the keys), drag any line between panes to resize, side to side or up and down, double-click it to even its panes. The Pane menu does the same from the keyboard: ⌥⌘ and an arrow moves the keys to the pane that way (of two, the one you used last), ⌥⌘] and ⌥⌘[ to the next and the one before, ⌃⌘ and an arrow moves the nearest divider that way (⇧ for a longer step), ⌃⌘= makes the tab even, ⇧⌘↩ zooms the pane in use (it fills the tab's part, the other panes put by and still running, the tab's row and its crumb marked with how many are hidden; ⇧⌘↩ again, a new split, a pane closed, a divider moved or a way to another pane draws them all again, while ⌥⌘] and ⌥⌘[ take the zoom to the next pane), ⌘W closes the pane in use (the pane you used last takes the keys; the last pane closes the tab), and Move Pane to New Tab (also in a pane's menu, and ⇧⌘\ in a tab of several panes) puts the pane in use in a tab of its own. Over a file, ⌘D and ⌥⌘↑ ⌥⌘↓ are the Pane menu's, not the editor's. Another tab picked shows alone; any of its panes picked again shows the tab as it was, as does coming back to the project or reopening the app: a work session comes back on the document or terminal you left in sight there, even when its agent opened others meanwhile (they wait behind it in its row), and nothing in it loads again. ⌘N opens another window, each with its own tabs, its own side and its own split. Drag a tab past the edge of its window and it becomes a window that follows the pointer; let go over another window's list and it goes in there. Closing a window closes its tabs. After a restart the other windows' tabs gather into the first. A terminal running a coding agent (Claude Code, Codex, Gemini CLI, GitHub Copilot, OpenCode, Hermes) shows the agent's mark and, under its name, the title its session sets. "+" opens a page, a terminal, the board, or one of those agents installed on your `PATH`.

Drag a tab from the side over the pages to split: the tab itself opens where it will land, live,
and the panes beside it glide aside to make room, each terminal keeping its text and size until
you let go; Escape, or back over the side, puts everything back. Dragged out past the window's
edge, it becomes a window of its own, showing the tab at once.

Split proportions are kept across project switches and restarts. Sidebar and divider resizing
can be cancelled with Escape; focus an edge or a divider and use the arrows along it
(Left/Right, Up/Down for a divider between panes one above the other; Shift for larger steps),
or Home to restore the default width or even its panes. Board updates preserve an active card
drag or IME composition instead of replacing its DOM underneath the interaction.

Terminals support ANSI colors, 256 colors and truecolor. They use their own terminal identity and
color capabilities rather than the calling agent's captured-output settings, so inherited
`NO_COLOR` or `FORCE_COLOR=0` does not make a new terminal monochrome. macOS tools such as `ls`
get `CLICOLOR=1`. You can still opt out in your shell profile or for one command, for example
`NO_COLOR=1 command`.

**tmux inside Localix Code.** A terminal says it is `xterm-256color` with true colour, and
`llxcode` and its version to a program that asks (XTVERSION); its terminfo name, asked by
XTGETTCAP `TN`, is the same `xterm-256color`. A program that asks its size is told its grid in
characters and, in pixels, its text area and one cell as the window draws them (`CSI 14 t`,
`16 t`, `18 t`, `19 t`; the terminal device's own size carries the same pixels). A terminal no
window has drawn yet answers zero pixels. tmux gives a terminal it does not
know the features its `TERM` names, so tell it what this one draws, in `~/.tmux.conf`:

```sh
set -g default-terminal "tmux-256color"  # where `infocmp tmux-256color` finds it; else screen-256color
set -g mouse on
set -g focus-events on                    # programs in tmux hear the window come and go
set -g allow-passthrough on               # a program that wraps its sequences for tmux reaches the terminal
set -as terminal-features 'xterm-256color:RGB:usstyle:overline:strikethrough:hyperlinks:sync'
```

The last line turns on curly and coloured underlines, overline, strikethrough and links
(OSC 8). It is matched by `TERM`, so it applies to every terminal that says `xterm-256color`.
Inside tmux the shell's command marks stay in tmux: no finished command is told from there.

| Keys | Does | Keys | Does |
| --- | --- | --- | --- |
| ⌘1…⌘8, ⌘9 | the project's tab by its place (one setting for the row), the last | ⌘L | address field |
| ⇧⌘], ⇧⌘[ | next, previous tab | ⌘R, ⌘[, ⌘] | reload, back, forward |
| ⌘T, ⌥⌘T, ⇧⌘B, ⇧⌘S | new page, terminal, board, Store | ⇧⌘M | page size |
| ⌘N | new window | ⌘F, ⌘G, ⇧⌘G | find in a page or a terminal, the next and the previous match |
| ⌘W, ⇧⌘T | close the tab (in a tab of several panes, the pane in use), reopen the last closed | ⇧⌘C, ⌘↩ | comment on the page, send |
| ⌘P, ⇧⌘A | search everything, search the sessions | ⌘Y, ⇧⌘E | history, Event Center |
| ⌘, | Settings | ⌘M | put the window away |
| ⌘O | open a folder as a project | ⌃⌘P, ⌃⌘W | switch project, close the project |
| ⇧⌘\ | split view: the tab beside the next one of its project; in a tab of several panes, the pane in use to a tab of its own | ⌘D, ⇧⌘D | a new terminal right of, or under, the pane in use, in its folder |
| ⌥⌘←→↑↓ | the keys to the pane that way | ⌥⌘], ⌥⌘[ | the next pane, the one before |
| ⌃⌘←→↑↓ | move the divider beside the pane in use (⇧ for a longer step) | ⌃⌘= | make the tab's panes even |
| ⇧⌘↩ | zoom the pane in use over its tab, and back | ⇧⌘O | open the page in your default browser |

In a terminal: ⌘K clears (a full-screen program such as an editor or tmux keeps its screen), ⌘← ⌘→ line start and end, ⌥← ⌥→ words, ⌘⌫ ⌥⌫ delete to the start and a word, ⌘↑ ⌘↓ top and bottom. ⇧↩ sends LF, a new line in a coding agent's prompt instead of submitting, and Enter at a shell. Option types your layout's characters until Settings → Terminal makes the left, the right or both Option keys Meta (⌥B and ⌥F move by words in a shell, as Alt does; ⌥↩ sends ESC CR). An input method (Japanese, Chinese, Korean, a dead key's accent) composes at the cursor and the program gets only what you commit. Drag to select (a double click a word, a triple click a line), the wheel and the trackpad scroll the history, and a right click offers Copy, Paste, Select All and Clear; a file dropped on a terminal is typed as its path, escaped for the shell, so an image dropped into an agent's prompt reaches it; a program that takes the mouse gets it. While a program reads a password, macOS's secure input keeps other apps from reading your keys. ⌘F finds in the screen and its history, any case and script ("привет" finds "ПРИВЕТ"), in a row under the terminal; Esc returns to it. Hold ⌘ to underline a link under the pointer (an http or https address, or one a program gave with OSC 8) and ⌘-click to open it: the window asks where, Open in Tab (Return) in a tab of the terminal's project, or Open in Browser in your default browser, unless Settings → Terminal → Open links says one place for every link. A program's copy (OSC 52) reaches the pasteboard only from the terminal you are typing in, in the window in front, and no program can read the pasteboard. A bell from a terminal out of sight puts the dot on its tab. Settings → Terminal → Ligatures turns off the letters a code font joins. The cursor blinks when the program asks it to (not under Reduce Motion), and a program that ended leaves a dimmed line under its last screen. On Linux, Super takes ⌘'s place in these keys and Alt is Option's.

**Settings** (⌘, or the gear at the top of the column) opens in the work session you are in, as a document of it; its values are the whole app's: theme, how much of the desktop the glass lets through, the interface and code fonts, the terminals' font size, which Option key is Meta in a terminal (left, right, both or neither), where a link ⌘-clicked in a terminal opens (asked each time, in a tab, or in the default browser), whether agents resume in their terminals, how long a command runs before its end out of sight is told (or never), and every shortcut: click its keys and press new ones (⌫ takes it off; one already taken asks first), reset one or all. They apply at once and are kept in `~/.config/llxcode/settings.json`.

</details>

<details>
<summary>Configuration</summary>

| Variable | Meaning |
| --- | --- |
| `LLXCODE_HOME` | Where the app keeps its log, screenshots and comments. |
| `LLXCODE_NO_WINDOW` | Terminals only: the app runs with no window. |

A password an agent should type but not see is saved once as a secret, which the agent asks you to do; it is kept in `~/.config/llxcode/secrets/` (0600), and the agent only ever sees its name.

</details>

<details>
<summary>The app's life</summary>

One app runs per user: opening it again brings its window. It opens as an ordinary window: a click on it activates the app, the green button zooms it to the available desktop area and restores it on the next click, and the yellow button (or ⌘M) puts it away: nothing of it is on screen, its pages keep drawing and your tabs stay, and the Dock icon brings it back. Nothing an agent does brings it back or puts it away. When an agent needs the window and the app is not running, it starts in the background and never takes your keys. The main window's close button quits, as ⌘Q (or the Dock's Quit) does: it asks first while terminals run a program, then ends everything. Its log is `app.log` in its home.

</details>

<details>
<summary>Security</summary>

Localix Code has no approval prompt of its own: **the agent's permission to use the window is the approval.** Allowing it lets an agent open pages, run scripts in them and start programs as you. Scope it as you would a shell.

- The app takes commands only on a unix socket (0600) in a 0700 directory, and serves only the user's own processes. Nothing listens on the network. The one TCP port is on the loopback (127.0.0.1, a port the system picks), open from the first page a window opens from disk until that window closes: see the next point.
- Pages are untrusted. A per-run token keeps a page from answering for the probe script. Only `http` and `https` load, plus your project's files served on loopback under an unguessable prefix (no dot-files, nothing outside the project, and only to a request that names that address).
- A page sees anything you are signed in to in this WebView. Do not let an agent type real passwords or card numbers it can read, or buy, book or submit personal data, unless you asked for exactly that.
- Dialogs are never accepted on a page's say-so: `confirm` and `prompt` get Cancel unless the agent says to accept.
- Passwords the agent should not see are saved secrets: the app types the value, and the agent sees only its name. Screenshots show what the page draws.
- A key an answer would carry (a GitHub, cloud, Stripe, Slack, GitLab, npm or model API key, a signed token, a private key) is shown to the agent as `[hidden: GitHub token]`, known by its shape. What you see in the window is not changed.
- A terminal an agent opens runs with the agent's environment, but for the variables that only say which session called, which its integration names.
- Screenshots are files in the app's home; the newest 30 are kept.

</details>

## Localix Code for VS Code

Localix Code is also an extension for VS Code and the editors built on it (Cursor, Windsurf and
others): the app's chat with the same agents, beside your code, over the same daemon, localixd.
It does not need the app. On its first run it installs `localixd` if it is missing (the signed
build from dl.localix.ai, its signature checked) and keeps it updated; the chat opens in the
Secondary Side Bar, and as many more as you like in editor tabs. Its id is `localix.code`.

In the editor it also:

- gives the agent what the editor knows of the code: the problems, definitions, references,
  hover text and symbols of its language servers, through a local MCP server;
- puts a selection or a failed test into the chat from where you are: the editor's Localix Code
  menu (Explain, Review, Write Tests) and Fix with Localix in the Test Explorer;
- writes the commit message from the staged changes, in the repository's style or your team's
  rules, from the sparkle in the Source Control title.

<p align="center">
  <img src="assets/vscode-dark.png" width="860" alt="VS Code on the same shop's project: the explorer on the left, cart.ts open in the centre with the agent's promo-code edit, and on the right the Localix Code chat in the Secondary Side Bar, where the agent searched, read the files, edited two and ran the tests">
</p>

<p align="center">
  <img src="assets/vscode-chat-dark.png" width="860" alt="The chat in a VS Code side bar, four moments: a new chat with what to start with and its keys; a message with three attachments over the field; an answer with its code, the two files it changed and the replies it suggests; and the agent asking a question with numbered choices.">
</p>

It is not in the editors' marketplaces yet. Each of its releases is tagged `vscode-v<version>`
and carries its `.vsix`: take `code-<version>.vsix` from the newest one on the
[releases page](https://github.com/localixai/localix-code/releases?q=vscode-v&expanded=true) and
install it (`cursor` or `windsurf` in place of `code` for those editors):

```sh
code --install-extension code-0.3.0.vsix
```

Or build it from this repository (Bun 1.4+): `bun install && bun run package`, then install
`apps/vscode/extension/code-*.vsix` the same way. Its source is
`apps/vscode/` and `packages/` here; what it does, its commands, settings and privacy are in
[apps/vscode/extension/README.md](apps/vscode/extension/README.md), and how it is built in
[docs/typescript.md](docs/typescript.md).

## Support

Localix Code is free and made by a small lab without investors. If it saves you time, you can [buy us a coffee](https://buymeacoffee.com/localix).

## Contributing

Start with [AGENTS.md](AGENTS.md) and [CONTRIBUTING.md](CONTRIBUTING.md). More: [ARCHITECTURE.md](ARCHITECTURE.md) · demo sites in `apps/desktop/demo/` · the landing page and docs site in `site/`

## License

MIT, see [LICENSE](LICENSE).
