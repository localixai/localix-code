# Changelog

All notable changes to Localix Code for VS Code (Localix ACP Client until 0.2.0) are
written here. The format follows Keep a Changelog, and versions follow Semantic Versioning.

## [Unreleased]

## [0.24.0] - 2027-01-02

### Added

- Call your agent: press the wave beside the microphone and talk until you hang up. A pause sends what you said, and the
  beginning of each answer is read to you. Speak over your agent and it falls silent, stops what it is doing and does what
  you said.
- Choose your languages and the voice that answers as you first set voice up. You are told when you can speak.

### Changed

- The composer is quieter: the folder, the frames round the branch and the changes and the empty ring are gone, and tips are
  only for a new chat.

### Fixed

- A chat no longer freezes on a long run of tool calls.
- The chat stays at its end when your agent asks something long.
- A double click on Send no longer stops the agent.
- A message you send while reading further up brings the chat to its end.

## [0.23.0] - 2026-12-30

### Added

- Speak a message instead of typing it. The microphone stands where Send does while the field is empty. The
  computer's own microphone listens and the computer turns the speech into text, for now on a Mac.
- Press ↑ in an empty field to bring back what you sent before.
- Answer the agent's questions from the keyboard: a number or the arrows and Return, and Escape for no.

### Fixed

- The effort, the model and the mode you pick stay, after a restart and in a new session.
- Every message in the queue can be edited, whatever is attached to it.
- A command such as /mcp works with a file open beside the chat.

## [0.22.0] - 2026-12-28

### Added

- A new Android phone, iPhone or Linux machine brings what it needs by itself, once you say yes: what
  will come and how much of it is said, and each part shows its bytes. Android needs no Android Studio.
- A device whose parts are gone offers Set Up in its place, and one run by an older version a restart.

### Changed

- New Session, Session History and Settings are in the panel itself. The editor hid them where the
  side bar was narrow or shared with another extension. The rest is in the title's … menu.
- What you attach stands in your words, where the caret is, and the agent reads both in that order.
- Your chats are apart from those another program has with localixd, once that program says its name.
- While an agent works, the light over the words and the turning rings move twenty and twelve times
  a second. They moved at the screen's full rate, and the editor drew its window anew for each move.

### Removed

- Buy Us a Coffee, from the chat's title, the command palette and the extension's page.

## [0.20.0] - 2026-12-25

### Changed

- Messages you send while an agent works wait in localixd, not in the panel: they go when the turn
  ends with VS Code closed too, every device shows the same queue, and it survives a restart of
  localixd, paused until you press Resume. This needs the localixd of this release, which the
  extension offers to install.

### Fixed

- A message sent as the connection drops is neither lost nor sent twice, and one taken back to edit
  cannot go out as well. Stop, Send now and Resume pressed then are done once it is back.
- Opening a chat that runs on another device no longer stops its agent, with the agents that give a
  chat's history only between turns: the rest of the chat comes once the agent is done.

## [0.19.0] - 2026-12-24

### Changed

- The extension's page is short: what it does, how to start and what it installs. The settings, the
  commands and the details of localixd are in the docs.
- It installs localixd 0.18.0. A chat its agent gives no title is listed by the first line of your
  first message, where it had no title before.

## [0.18.0] - 2026-12-23

### Changed

- An agent that uses the editor's tools in a chat whose VS Code window is closed is told to open
  Localix Code for VS Code, by that name. This needs the localixd of this release, 0.17.0, which the
  extension offers to install.

## [0.16.0] - 2026-12-23

### Fixed

- Messages left waiting after Stop stay with their chat however many other chats you open.
- A form or a link asked by a subagent that runs in a session of its own shows in its chat. Before, it
  never appeared, and the subagent was told you had declined.
- A chat opened again shows the subagents still at work in it and what each of them asks. Once the
  chat's turn had ended they were missing, and their questions were refused before you saw them.
  This needs the localixd of this release.
- A subagent's older steps, read as you scroll up, stand with the subagent. They read as the chat's
  own.
- A question in a chat that is not open in this window is left for you, here or on another device.
  Giving such a chat to a prompt, or a chat closed here by itself once more than eight were open,
  refused the agent's question on every device before you saw it.
- A question from a subagent that works on after the chat's turn stays until you answer it, and the
  chat is idle again after your answer. The question left the screen as the turn ended, so the
  subagent waited for ever, or the chat went on saying it worked and kept your next messages waiting.
- A change near the end of a very long file (past about 120,000 lines) can be shown and undone.
- A chat in an editor tab is there again after the window is reloaded. It came back as a new chat.
- An issue or a pull request with more than 100 comments gives the agent its latest ones. It gave
  comments 91 to 100. A pull request with more than 100 changed files says how many there are in all.

### Security

- When a downloaded localixd fails its signature or hash check, or you cancel its install, nothing
  is run through npx in its place: the chat says why, with Retry and Install from a Terminal.
- Generate Commit Message runs only in a mode of the agent's that reads and changes nothing: Plan,
  or a read-only one where the agent has no Plan. An agent with neither is not asked, and you are
  told.
- Insert into Terminal asks before it takes a block of several lines, and shows them: a shell runs
  the lines as they come. A single command is typed and left for Enter, as before.
- On a computer shared with others, a file you drop, an image or context you open is kept only in a
  temporary folder that is yours alone: one another user made in its place is refused.
- localixd run through npx, or updated through npm because it is too old, is never older than the
  one this extension is built for. When dl.localix.ai cannot be reached the chat now works through
  npx: before, a version was started that the extension cannot speak to.

## [0.14.0] - 2026-12-22

### Added

- The agent renames a symbol everywhere it is used in one call, through the language server, and is
  told where the old name is still written (an export kept under it, a comment, a text). Nothing
  is changed when a file has edits you have not saved.
- The agent finds what implements a symbol and its type, and reads a file's outline.
- The agent sees which file you look at and the lines you selected, and what each terminal runs or
  how its last command ended.

### Changed

- The agent has the window's tools from the first turn of a chat, instead of looking them up.
- Takes localixd 0.15.0 and its SDK: a chat it remembers opens at once, and the first words of an
  answer come as the agent says them.
- New models show up on their own: an open model picker takes the models an agent added since.
- Shares the app's ui: every button shows that it is pressed, the keyboard's ring is one on every
  control, and `<mark>` and `<u>` are drawn in replies.

### Fixed

- In a narrow panel the message field's invitation is no longer cut in the middle, and the model
  picker stays inside its chat.
- In a light theme green text is readable.
- Problems the agent asks for right after an edit are of the file as it is now. Before, the editor
  had not looked at the edit yet and the agent was told "No problems". The files that use what
  it changed are looked at too, so a call the edit broke is found in a file nobody opened.
- A question asked while a language server starts or reads the project waits for it. Before, the
  agent was told that a symbol has no definition, or got a part of its uses.
- A command the agent runs in a terminal is answered with that command's own output, as soon as it
  ends. Before, the answer could be the previous command's, came only after the whole wait, or
  was empty in a terminal just opened. A progress bar reads as its last state.
- A folder opened through a link: the agent's files are the ones you have open, not a second copy
  beside them.
- A symbol whose line has moved since the agent read the file is found where it is now.

## [0.12.8] - 2026-12-21

### Changed

- Takes localixd 0.14.0 and its SDK: a chat opens with its newest turns in one answer and is
  drawn once.
- Shares the app's ui: what needs the Localix Account stays on screen, out of reach, with a line
  saying why and Sign In… under it.

## [0.12.7] - 2026-12-20

### Changed

- Takes localixd 0.13.0 and its SDK, whose streams through the relay carry channels
  (`localix-relay.v2`); the extension itself reaches the daemon on this computer as before.
- Shares the app's ui: a chat's acts slide out from its row on a narrow touch screen, and sheets
  under a finger are the window's dark glass.

## [0.12.6] - 2026-12-19

### Changed

- Updates the embedded chat UI and shared core: upgrades `@localix-ai/flowdown` to `0.11.5`,
  isolates the composer dock from 60fps streaming updates, fixes memory leaks across UI/runtime/core
  and generated `@localix-ai/localixd-sdk` peers (`@localix-ai/flowapi` `0.5.0`), makes session
  opening and switching seamless, persists per-harness chat `mode`, and polishes Ask deferral,
  diff highlighting, and floating jump controls.

### Fixed

- Reconnects reliably after window focus or panel visibility changes by feeding `wake` into the
  shared core, and fixes daemon restart ordering so `localixd stop` no longer races a premature
  auto-respawn.
- Prevents extension deactivation from emitting late `exited` or timer events back into the loop,
  and stops caching timed-out login-shell `PATH` lookups.
- Closes commit-message daemon processes cleanly on error and fails fast if the connection drops
  before the turn finishes.
- Registers a `WebviewPanelSerializer` for `localix.panel` so persisted chat editor tabs restore
  cleanly across VS Code reloads, and cleans up disposed panel routes and early queues.
- Isolates captured terminal output by terminal object reference rather than terminal name so
  multiple terminals with the same name never overwrite or clear each other.
- Serializes editor MCP server start/stop transitions on configuration changes and guards workspace
  and update watchers against firing after disposal.

## [0.12.5] - 2026-12-18

### Changed

- Requires `localixd 0.12.0`: fixes post-sleep sign-in (`invalid_dpop_proof`) and relay disconnects,
  loads login-shell `PATH` when started outside a shell, sorts sessions by parsed UTC activity
  timestamp, bounds stalled session opens, adds `localixd mcp`, and hardens stability and
  performance across all daemon layers.

### Fixed

- Shows a clear message when an agent reports a session is no longer found (`-32002`) instead of
  hanging while loading.

## [0.12.4] - 2026-12-18

### Changed

- Antigravity replaces Gemini CLI in the agent list and keywords; agent sign-in takes a pasted
  link, code or key in place.
- Steadier sessions and calmer UI: no jump while scrolling a chat, Escape closes the top layer only,
  a part that fails to draw says so in place.

## [0.12.3] - 2026-12-17

### Security

- Confined all VS Code window and language-server MCP file/terminal operations to open workspace
  folders using canonicalized paths (`workspaceUriOf`).
- Enforced strict `http:`/`https:` scheme validation before opening external page/element links,
  private per-user temporary directories (`0700`/`0600`), and `MAX_FILE_BYTES` bounds on dropped
  files.

### Changed

- Polished UI controls, motion, focus trapping, VS Code light/high-contrast theme tokens, and
  bounded LRU hierarchy caching across sessions, files, and editors.
- Updated Marketplace metadata, README commands/privacy documentation, and homepage link.

## [0.12.2] - 2026-12-17

### Changed

- Unified session wording across commands, menus, and history (`New Session`, `Session History`,
  `Sessions`, `Untitled session`) while preserving all existing command IDs.
- High Contrast Light themes now set a matching light `color-scheme`, chat typography scales with
  VS Code's font size, bottom-panel placement uses `--vscode-panel-background`, waiting views sit
  inside the standard `.lx-ground.lx-app` layout, and `blob:` images are allowed in webview CSP.
- Consistent selection highlights, focus rings, z-index layers, and shared `--lx-ground` /
  `--lx-raised` defaults across all embedded views.

### Fixed

- Tool call screenshots returned by browser and window tools now render inline with a click-to-zoom
  preview instead of being dropped, and terminal/command output URLs and file paths (including
  files outside the repository) are clickable.

## [0.12.1] - 2026-12-17

### Fixed

- In a folder you have not trusted (Restricted Mode) the extension was off without a word: no
  icon, no chat. Its chat is now there and says why it waits, "Localix Code works in a folder you
  trust: its agents read, edit and run commands here.", with Trust This Folder…, the editor's own
  trust editor; every command says the same. Nothing else runs there: localixd is neither looked
  for, downloaded nor started, no agent runs, and no setting of the folder is read. Once you trust
  the folder, the chat starts in the same window, with no reload.
- The line over the chat's input ("No coding agent runs on this computer yet.") wraps in a narrow
  panel instead of being cut, and Add Agent… stays whole.
- Signed out of your Localix Account, Settings › Computers › This Computer shows Remote Access
  with Sign In…, and the globe in the chat's input offers Sign In to Turn On…. Before, nothing
  said that Remote Access exists until you had signed in.
- This Computer's page is headed This Computer, not Computers.
- What changed after the chat had opened (your Localix Account, the engine's state and version,
  the projects, the starred models, the page's flags) did not reach the chat when the chat was
  open before the engine answered, as on the first start, when localixd is downloaded: the chat
  kept what it had at its opening until it was reopened. Each change now shows at once.
- While the chat's panel is closed or hidden it still takes what the engine sends, so it is up
  to date the moment you open it.

## [0.12.0] - 2026-12-17

### Added

- Remote Access: Settings › Computers › this computer has the switch that lets your phone and
  other browsers signed in to the same account reach this computer (off until you turn it on),
  with Open on Your Phone… while it is on; the same switch is a globe at the right end of the
  composer's row. A chat running over a minute with it off offers it once.

### Changed

- Machines… is Computers…, and the engine's name and version are no longer on a computer's state
  line (they are under its Advanced).

## [0.10.1] - 2026-12-16

### Changed

- The extension's identifier in the marketplaces is `localix.localix-code` (`ext install
  localix.localix-code`): the Marketplace holds the bare name `code`, so `localix.code` could
  never be published. A copy installed from a `.vsix` under the old identifier is a different
  extension to the editor: uninstall it once.

## [0.10.0] - 2026-12-16

- A device has a role on each machine: View, Work or Manage. A machine's Devices page lists every
  device of the account with its role in words, and a device's own page gives its role and its
  terminal's rule (Ask, Always, Never). Letting a new device in asks its role, Work unless you
  choose otherwise.
- A device's ask on the machine (a terminal for a browser of the account) is answered Once, For
  Now (while the device stays connected) or Always. Before, every Allow was for good.
- Signing an agent in is a step, not a terminal to read: the panel says where to continue, shows
  the code to type there with its copy, and opens the page by a button; the program's screen is
  one step away.
- Plan Usage reads as the rest of Settings: a group per agent, a row per limit with when it
  resets, its share and a short meter. A limit past its own reset shows no figure and warns of
  nothing.
- The composer no longer steps down as a window reloads: the branch and changes chips keep their
  place until the folder's Git is read again.
- Needs localixd 0.10.0.

## [0.8.0] - 2026-12-15

- Settings is one column beside its list, each row's buttons quiet on the column's right edge.
- Sessions lists your own work first; sessions started elsewhere wait folded under one line,
  Other Sessions.
- localixd's log reads like a console, its times in your own time zone, with a day's heading
  where the day changes, and fills the panel.
- A terminal scrolls with the wheel and the trackpad; over `less`, `man` or `top` the wheel sends
  arrow keys, as in a terminal app.
- When the localixd answering is an older one kept because it runs work, the event center says a
  newer one is ready, with a way to localixd's panel and its Restart.
- Add a Coding Agent… opens Settings on Agents, and a new chat with no agent keeps its quiet
  start list.
- A chat with Localix CLI starts again: localixd 0.9.0 no longer hands it the window's tools in a
  form it refuses. Needs localixd 0.9.0.

## [0.7.0] - 2026-12-15

- Settings in the chat's title bar: a gear opens the one Settings on its list. More holds
  Machines… and Agents… (each opening Settings on its section), then Show Logs and the daemon's
  settings file. Menus and the model's settings stand on the editor widget's own ground again.
- The lab's bird as localixd draws it: a chat's editor tab shows the light bird on a dark theme
  and the dark one on a light theme, with no square behind it, and the extension's icon is
  localixd's logo. Settings' head says the whole way ("Settings › Machines › This Machine") with
  one Back, the section's own second Back gone.
- The project's files and Git come from localixd, as in the app: the text an agent's edit is
  shown against and an undo's write (which names the version it replaces, so a file changed
  meanwhile is never written over), a link in the chat, a picked or dropped image, the `@`
  list's folders and file search, the changes over the composer (heard from the daemon's watch
  of the folders), a repository's changes, commits and branch as context, and the diff a commit
  message is written from. The extension reads no file and asks the editor's git extension
  nothing. A path outside the workspace and the chats' folders is neither read nor written, and
  a warning says so; a link to one is no link. Generate Commit Message from the command palette
  copies the message when no Source Control box is at hand. An image is attached as one up to
  4 MiB (5 MB before), the most localixd reads of a file at once; a larger one goes as a file.
  Needs localixd 0.8.0.

- Everything that informs you uses the editor's own surfaces, through one event center: installing
  or updating localixd is a notification with a progress bar (the download filled by its bytes)
  and a Cancel, an update that goes by itself and the commit message being written are quiet
  progress in the status bar and the Source Control view, a failure is one message with its
  button (Retry where a retry exists), and an event is shown once, not again.
- An agent waiting for you while no chat is on screen (a question, or a turn that ended) is a
  count on the chat's badge and in the status bar, and clears when you open a chat. The pop-up for
  a question about a chat that is not shown stays only while another chat is on screen.
- A localixd update that went by itself no longer pops a message when it finishes.

## [0.6.0] - 2026-12-09

- Manage localixd, in the chat's title menu: the daemon every client speaks to (its version and
  state, Restart, Logs, Settings), its agents, the starred models, the chat's settings and the
  plans' usage, on one screen that is the same in the app, Chrome and the phone.
- The chat's settings (Enter sends, Keep thoughts open, Offer the open file as context, your
  rules for commit messages) and the recent models are kept by localixd, the same in every
  client of it, and set in Manage localixd. The settings `localix.enterSends`,
  `localix.showThoughts`, `localix.implicitContext` and `localix.favoriteModels` are gone. A
  repository's own `localix.commitMessage.instructions` stays in its `.vscode/settings.json`
  and wins in it.
- localixd is installed at its latest release, never older than the daemon this extension is
  built for, so a fresh install no longer meets "This localixd is older than this client needs".
  A daemon newer than the extension serves it too: both sides speak a window of protocol numbers.
- Install, for a localixd older than this extension needs, no longer reinstalls the same release
  in a loop: when the latest release is no newer than the copy found, the panel says "No localixd
  release speaks this client's protocol yet. Update localixd when one is out, or install the
  matching version by hand." and offers Show logs.
- Each install and update of localixd ends with `localixd browsers`, as its own installer does,
  so Localix Code for Chrome can start it. A failure is only logged: a localixd older than that
  command does not know it.
- A chat opened again shows the files, lines and context you attached as their chips, not as the
  agent's text (`[@name](file://…)`, `<context ref>` blocks).
- On a system localixd has no build for yet (Windows today), the panel says so once and calmly:
  where localixd runs, read from the release itself, and a link to read about it; nothing is
  retried and npx is not tried, where it used to start localixd again every few seconds. The
  day a release has a build for the system, it installs as anywhere else.
- npm and npx run on Windows: their `.cmd` shims, which Node starts only through a shell, are
  replaced by the `node` beside them running npm's own script, with literal arguments; a tool
  is looked for only under the names `PATHEXT` allows, so the extensionless `npx` script is no
  longer taken for a program (`spawn ... npx ENOENT`).
- First public release (0.6.0): the extension is published to the Visual Studio Marketplace and,
  once its namespace is claimed, to Open VSX (Cursor, Windsurf, VSCodium), by the `vscode-release`
  workflow with Trusted Publishing and no stored token; the GitHub release follows. **If you
  installed a `.vsix`, install Localix Code from a marketplace once: a `.vsix` never updates
  itself.**
- The listing says what it is and does: the README's first screen states that the extension
  downloads and runs `localixd`, from where and how it is verified, and that macOS and Linux are
  supported; a new icon size (256 px), a dark gallery banner, more keywords, the Q&A and the
  tip link, free pricing. The extension runs where the workspace is in remote windows, and is off
  in an untrusted or virtual workspace, since agents run commands in the folder.

- Starred models live in localixd, the same in every client of it (the app, the phone): the
  ones in `localix.favoriteModels` are carried there once on the first connection, and the
  setting is cleared.
- A model of another agent in a chat that has started lists with its agent and starts a new
  chat with it when picked, in the chat's folder, in place of the button that only offered one.

- A place gone to is shown, as in the app: Open Daemon Settings shows the daemon's settings
  alone (its path and automatic install), and a file the chat opens at its lines lights those
  lines for a moment in the editor's own colour for a place it goes to.
- Signing an agent in follows ACP for every agent: the agents panel offers the ways the agent
  names, several as one Sign In with a list to pick from; what the agent asks while it signs in
  (a page to open, a key to give) shows under its row and is answered there. A way that is a
  program of the agent's own runs where the host can show it: a terminal of the editor, a
  server of the phone. Localix Code for Android names no agent's sign-in command any more.
- One line over the composer says what needs the person, one thing at a time, each with the
  action recommended for it: an agent that is not signed in ("Claude Code is not signed in",
  Sign In), known as soon as it is chosen and gone once it says it is signed in, never an error;
  a reply that failed or a chat that did not start, in the agent's own words (Retry when the
  message can be sent again); a plan limit near (Details, ×). Its words stay on one line and
  scroll sideways when longer; the line steps aside while the list of commands is open. Once
  anything follows a failure, it reads as a line of the chat.
- "/" opens the list of commands even before the agent has said any, and says "No commands yet".

- When localixd stops or restarts, the chat stays as it was under the page that says so, and its
  history, fetched again when it comes back, takes the place of the rows already shown only once
  it is whole: the chat no longer empties, fills again and jumps to its end.

- The model's settings (effort, fast mode and the agent's other options) have a chip of their own
  beside the model's; the model's picker holds the models alone. A tag of a setting that is on
  opens them.

- Agents: adding one by its command is folded at the end of the panel, after the registry.

- A tool's time stands at its row's right edge, before its chevron.

- On a touch screen a control no longer keeps the grey of a pointer resting on it after a tap.

- Agents: the registry no longer offers an agent already on the machine, by its id or its name.
  An agent being added is among those on the machine at once, its step and a thin bar of the
  steps done under its name.

- The usage warning over the composer lies over the chat's foot: its coming and its closing no
  longer move the composer.

- The model picker's effort is one row like the other settings, its value and a chevron that
  opens its levels below, instead of a strip of buttons across the picker.

- A chain of one tool call is that call's own step: it opens straight to its output, with no
  chain line folded around a single step.

- The ui's pages build on a shared Tailwind base (its theme on the chat's tokens and a reset
  that touches only controls drawn with utilities); nothing the chat draws looks different.

- A chat the host shows takes the place of a panel over it: New Chat, or a session a command
  opens, closes Chats, Usage or Agents instead of opening under them.

- A terminal's output, as the agent reads it through `window` or `@`, has plain line breaks,
  not the terminal's carriage returns.

- The chat's Chats, Usage and Agents panels keep their back button and title on the tab's left
  edge, as the chat's own header does, with the list in the middle; Usage with no agent
  reporting says so in one quiet line in its middle.

- The agent works this window as it works the app's, through the same `window` tool: `list`
  says the workspace (its folders, the branch and the files uncommitted, the problems) and then
  the files open in editors and the terminals, and later only what changed; it opens a file at
  a line or a terminal with its program, types into a terminal and waits for its output, reads
  a tab as text and closes one. What VS Code has no place for (a page, the board) is not offered.

- Over the composer, the repository's branch with the commits to push and pull, and how many
  files changed: the branch opens the editor's branch picker, the changes the Source Control
  view. The same chips as the app's.

- The status bar's usage tooltip says a limit as the chat does (`Resets in 2h 9m`, `90K of 200K`,
  `$1.23`, and why stale figures are dim): one set of words for both.

- The chat reads what the editor can do from the host itself: its keys come from the
  extension's own key bindings and its drop hint from the extension, so the shared chat no
  longer carries either. Nothing you see changes.

## [0.5.0] - 2026-12-04

- Manage Agents adds an agent the ACP registry does not list, by its name and the command that
  starts it (`llx acp`, a path in quotes with its arguments): the command is split as a shell
  splits it, nothing of a shell run, and localixd keeps the agent in its `harnesses.toml`. One
  added so is removed as one added from the registry is. Needs localixd 0.5.0.
- One usage ring by Send in place of the ring and the plan chip: pointed at, it shows this chat
  (its context, last turn and totals, each a figure with a dim line under it, and Compact now);
  pressed, it opens the usage panel with every agent's plan. It draws no figure beside itself,
  and it no longer falls back to the plan's fullest window, so the composer's row no longer says
  the same weekly figure twice. A plan window is one quiet row: its share, a thin bar and when it
  resets.
- Near a plan limit, from 80% (was 90%), a line over the composer: a clock, "Approaching weekly
  usage limit" ("… reached" when full), the reset as "Resets Mon, Dec 7, 9:00 PM", Details, which
  opens the usage panel, and ×.
- A chat opened again starts at its last message and stays there while its history comes in;
  it used to stop somewhere above, as a late scroll event read as the person scrolling up.
- A new chat says "Starting the chat…", or why it did not start with a Retry, in its middle as
  every waiting place does, no longer in a corner over the composer.

- Usage shows Claude Code's and Codex's plan windows out of the box, kept across restarts
  (localixd 0.4.0, which a new install takes), and each agent's plan and account beside its name;
  the agents panel shows them too. Usage names an agent that has not said its windows yet instead
  of drawing nothing, and opening it asks for fresh figures.
- A chain of tool calls unfolds its steps where it stands in the chat; the Activity panel that
  opened over it is gone.
- A new chat in a window with no folder says to open one and opens it from its button, instead of
  a composer with no model or mode.
- "Starting the chat…" stands over the composer in its column.
- On a machine with no agent that runs, a new chat offers the agents to add; an agent that must
  sign in first says so with Sign In; a missing localixd is said in one line with Install.

## [0.4.0] - 2026-12-03

- Every empty or waiting place in the chat stands in the middle: "Loading earlier messages" in a
  chat whose history is still being read (no longer at the top, and no longer beside "Ask anything
  to start"), "Starting localixd", and the chat list's "No chats yet" and "No chats match".
- Agents are added, removed and signed in from the chat, with no terminal: **Localix Code: Manage Agents** (the
  `+` under the agents in the model picker, or the command) lists the agents on this machine and
  the ACP registry's, each added with its button while the steps of installing it show; one added
  from the registry is removed with its own, and an agent that signs itself in does it with Sign
  In. Needs localixd 0.3.0.
- A press on the usage ring by the send button opens Usage: every agent's plan usage over the
  chat; pointing at the ring still shows its card. The chat history holds the chats alone.

## [0.3.0] - 2026-12-03

### Added

- The editor's context menu has a Localix Code submenu on a selection: Explain, Review and Write
  Tests put the lines and what to do into the chat, ready to send.
- A failed test's message in the Test Explorer offers "Fix with Localix": the test's lines, its
  message (cut at 4,000 characters) and what to do go into the chat.
- Generate Commit Message, the sparkle in the Source Control title: the agent reads the staged
  changes (every uncommitted change when nothing is staged) and the repository's recent subjects,
  and writes the message into the commit box in a few seconds. It runs in a session of its own
  that is deleted after, in the agent's Plan mode when it has one, may run no tool, and commits
  nothing.
  It follows the style of the repository's recent subjects, and your own rules over it when
  `localix.commitMessage.instructions` sets some (a convention, a language, a ticket).
- The agent can use this window's tools through a local MCP server (`localix.editorTools`, on):
  problems, definition, references, hover and symbols from the language servers, which find a
  symbol's uses exactly where a text search guesses, and the tools other installed extensions
  declare. The server listens on 127.0.0.1 with a token of its own and refuses web pages.

### Fixed

- A turn the agent could not finish says why in the chat, in the agent's own words (not signed
  in, a model it cannot reach), instead of a bare "Ended: error".
- The model chip names the effort only when one is chosen: an effort left at the agent's default
  no longer reads "Default Default".
- The last answer keeps its Copy in sight when the turn's changes card comes after it; before,
  the card took its place as the transcript's last row and the Copy hid.
- The message field no longer sits on a grey fill: it stands on the panel with a thin edge, a little
  brighter when pointed at and more when typed in, as in the app. A high contrast theme still draws
  its own edges.
- A long chat streams as fast at its fortieth answer as at its first: a streamed word no longer
  makes every row of the conversation be checked again (the work a word costs stays flat, a
  quarter less in all over forty answers).
- A chat whose agent restarted and cannot open it again says so and to start a new chat, instead
  of "Not offered: session/resume is not offered" on every message sent, each with a Retry that
  could only fail again, and on the chat VS Code opens again at its start.
- Pointing at the same lines twice shows one chip: the editor's chip steps aside when those lines
  are attached already.
- A message is sent, and a new chat started, in an editor that loads the page without the
  browser's `crypto.randomUUID` (a page that is not a secure context): the prompt's key is made
  from random bytes there.

### Changed

- Built on localixd's SDK 0.2.1.
- The chat's controls are framed as the composer is, with no grey fill: attachments, the
  agent chooser, the new chat card, the history search, a question's own answer field, its
  counter and choice numbers, key hints, keycaps and the head of the changes card.
- The status bar says Localix Code, as the panel and the commands do (it said Localix).
- It names itself `localix.code`, its id, to localixd and in the requests it makes to
  dl.localix.ai and GitHub (it was `localix-vscode`, the old repository's name).
- Its source moved into the Localix Code repository
  ([localixai/localix-code](https://github.com/localixai/localix-code), `apps/vscode/` and
  `packages/`): one product, one repository. Its issues and releases are there now, its releases
  tagged `vscode-v<version>`.
- Localix Code in the editor: the extension is **Localix Code for VS Code** (it was Localix ACP
  Client), one product with the Localix Code app, both on localixd. The panel, its tab, the
  commands' category, the log output and the status bar say **Localix Code**. Its id is now
  `localix.code`: an install of 0.2.0 or before is another extension, uninstalled by hand.

## [0.2.0] - 2026-12-02

### Added

- Subagents that run as their own sessions (ACP v2 `subagent_update`, as Claude's adapter sends
  them through localixd): a card in the chat where the subagent starts, its task, steps and
  report in its own layer (drawn once when its last message already says it), its state apart
  from the chat's turn, Stop by its session, and a question it asks shown in the chat (localixd
  0.2.1 or later puts it there). No harness rule is needed for them any more.
- Buy Us a Coffee, a cup after History in the chat's title bar (and in the command palette),
  opens the lab's tip page.
- Escape stops the turn while the agent works and the field is empty; the Stop button's tooltip
  says so.
- Retry under a reply that failed: it sends the message the agent did not take again, once,
  while that failure is the last thing in the chat and no turn runs.
- Merge in the queue: with two or more prompts waiting, the first row makes one message of them
  all, the words in order with a blank line between and each file once.
- Refresh in the usage card reads the plan's windows again now.

### Fixed

- When the newest localixd cannot be learned, the extension runs 0.2.1 through npx, not 0.1.0,
  which this version cannot speak to.

## [0.1.0] - 2026-12-01

### Added

- A queued prompt can be sent now: the first in the queue has Send now, which stops the running
  turn and sends it next, and the rest of the queue goes on after it. Any queued prompt can be
  taken back into the field to edit (when what it carries has a chip to come back as).
- After a stop the queue is held, and a line in the composer says so, with Resume; writing again
  ends the hold too, and the queue goes after the new turn. Before, a held queue had no way to
  go on.

- A new chat offers the agent's commands in `/` before it starts: the ones localixd says for the
  folder (`session/options`), or those of a chat already open with the same agent.

### Changed

- Chips in the composer behave as the editor's own chat: Backspace or Delete on a focused chip
  takes it out (the focus moves to the next one), a right click gives the editor's menu (Open,
  Open to the Side, Reveal in Explorer, Copy Path, Copy Relative Path), and an image chip shows
  a larger preview while pointed at or focused, in sent messages too.
- A subagent stands on its own card in the conversation (its name, phase, time, the step it is
  on, Open and Stop) instead of inside a folded run of tool calls.
- Cmd/Ctrl+Enter answers a question from anywhere in it, a text field too.

- "Working" stays at the foot of the conversation for the whole turn, through a question too
  ("Waiting for you"). It used to hide whenever a step showed work itself or the turn waited for
  a moment, so it came and went with every tool call and moved everything under it. Its seconds
  count from the turn's start, as plain text (`2m 33s`), instead of restarting and rolling, and
  it has no spinner of its own: the step at work keeps the one spinner on screen.

- Every chip opens what it points at, in the composer and in sent messages: files at their
  lines (Alt: beside), folders in the explorer, problems in the Problems view, a terminal brought
  forward, changes, a branch or a commit in Source Control, issues and pull requests on GitHub,
  another chat in the chat. Images open in the editor's preview, and the context a sent message
  carried opens as the very text that was sent. Chips show they are clickable on hover.
- Typing while a reply streams no longer jolts the conversation: the field grows by itself
  instead of being measured on every key, and a conversation at its end stays there when the
  composer grows.

- A permission question says what in a few words ("Run this command?") with the command once,
  under it, and lists the agent's options as numbered rows: Enter takes the marked one, Escape
  refuses. Key hints draw Enter with the editor's own glyph.
- Dragging onto the chat shows a marching outline and a tile that lifts, and a drop ripples from
  where it fell. Files from the Finder drop without Shift, any kind: a webview gets no path, so a
  file that is not an image is kept as a temporary file and attached as a file chip (up to 25 MB).
  Files from VS Code's own views (Explorer, tabs) still need Shift held, as the editor decides.
  An image dragged from the Explorer is attached once, not twice.

- A question to the person takes the composer's place instead of standing over it: who asks
  (the agent, or the subagent whose step it is) and where it stands among those waiting, Enter
  for the main answer and Escape to refuse. The agent's own question tool shows each question as
  a step: its answers with what they mean, several ticked where allowed, and an answer of your
  own. Before, several answers were left out, and a set of questions was one long form.
- The plan, queued prompts, subagents and background work are strips in the composer's top.
  The subagents' strip lists the turn's subagents as a tree until your next message, finished
  ones too; a background subagent is listed there once, not again as background work.
- A subagent opens in the chat's place, with its task first and its report last; the composer
  shows its state and Stop, and the way back is one press in the strip, Escape or Alt+←.

- When localixd ends on purpose after it greeted (a new version taking over, `localixd stop`),
  the extension connects again at once and quietly instead of reporting a stop and waiting.
- "Restart Daemon" restarts the daemon every window shares (`localixd stop`, then a new start),
  and asks first when chats are running, since they would stop in every window.
- The extension speaks to localixd through `@localix-ai/localixd-sdk`, the daemon's own client:
  every message from the daemon is checked against the daemon's schemas before it is used, and
  the extension keeps no copy of the protocol of its own. A message that does not fit is logged
  and not used; an answer that does not fit shows as an error, as a refusal does.
- A prompt carries only ACP's own fields: no key of the extension's rides in its `_meta`. In the
  window that sent it a prompt looks as before; in another window or after a reload a symbol's
  chip reads as its file and lines (`name.ts:3-9`) and an image shows without its file name, as
  they already did after a reload. An image another client sends with a `uri` is named by it.
- A daemon is stopped by closing its input; one still running 3 seconds later is asked to stop
  (`SIGTERM`), and one still running 2 seconds after that is killed (`SIGKILL`).

### Fixed

- The compact control no longer shows on a chat with nothing in it.
- A question localixd withdraws (answered on another device, or its work ended) leaves the chat
  and is answered as cancelled, as ACP asks. Before, it stayed until the turn ended.

## [0.1.0] - 2026-11-29

### Added

- The chat opens on the right (the Secondary Side Bar) by default; `localix.location` and
  "Move Chat…" put it on the left or in the panel, and a view you drag yourself stays there.
  `localix.openInEditorOnStart` opens it as an editor tab beside instead.
- localixd installed with npm (`npm install -g localixd`) is recognised and updated through
  npm; when nothing is installed and the signed download fails, the daemon runs through
  `npx localixd` until it is installed. On macOS the login shell's `PATH` is read once so
  version managers' `node`, `npm` and `npx` are found from an editor opened from the Dock.
- localixd stays current: a newer release is looked for at start and when the window comes to
  the front (at most every six hours) and whenever the daemon starts with another version. A
  daemon of ours that speaks an older protocol is updated at once; one installed another way is
  explained, with Install Ours; a newer one asks for an extension update. After the extension
  itself updates, a note offers What's New. The status bar tooltip names both versions.
- The chat's native title carries its actions: New Chat, Chat History and Open in Editor, and in
  the overflow Rename Chat and Delete Chat (on a session, unless the device denies them), Show
  Logs and Settings; the session's title is the view's description and an editor tab's title.
- Commands "Fix Problems" and "Review Changes" put the workspace's problems or changes into the
  chat with a request; the start page gets the problem and change counts as they change.
- The status bar shows the plan limit (`~` when from before a reset, the harness's name when
  several report), turns yellow at 80 % and red at 95 %, and its tooltip draws every harness's
  windows with a bar and the time to reset, and the active chat's context and cost.
- Starred models (`localix.favoriteModels`) and the last 8 models picked (kept across windows)
  reach the page's model picker with the settings.
- localixd installs itself: when the daemon is missing the extension downloads it from
  dl.localix.ai, checks the release signature, the build's hash and its version, and places it
  as the install script does; a newer release is installed once a run and the daemon restarted
  when no turn runs. `localix.autoInstall` (on by default) turns it off; the command
  "Localix: Install localixd" installs on demand.
- The `@` list and Add Context… browse levels with a breadcrumb: folders, symbols, Git
  (changes, branch against its base, commits, changed files), terminals, problems, chats and
  GitHub issues and pull requests. Commits, branches, issues, pull requests and chats attach as
  context.

- Context chips read at send: selection, symbol, problems, a terminal's last command, a
  repository's changes, folders and images. The `@` list offers open editors, context rows and
  recent files, and searches files, folders and symbols within a time budget.
- The composer collects context as chips in one scrolling row over the field (accepting an `@`
  row turns it into a chip; Backspace at the start removes the last one), shows the focused
  editor as a dimmed chip with an eye to leave it out, and lays its toolbar out to the width it
  has: pickers fold from the right to a shorter name, then to their icon, never to a cut word.
  "+" opens Add Context…, files from disk, or `@`; files dropped with Shift held become chips.
- Add Context… picker, implicit focused-editor context (`localix.implicitContext`), clickable
  paths, code block actions (insert at cursor, new file, terminal).
- Add to Chat from the editor, its tabs, the explorer (folders too), the terminal, Source
  Control and the Problems view; Fix with Localix and Ask Localix about This in the light bulb.
- A turn's changes in one multi-file diff, undo of one file's change, and explorer marks for the
  files agents changed in open sessions.

### Fixed

- No log lines are written to the output channel after it was closed on deactivation.

### Also in 0.1.0

- A chat talking to `localixd acp` over standard input and output (ACP v2); the extension starts
  no agent itself. Agent edits open in the editor's diff view.
- A notification when a question waits and no chat shows its session.
- A "Localix ACP" log output with the daemon's messages. No telemetry.
