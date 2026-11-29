# Changelog

All notable changes to Localix ACP Client are written here. The format follows Keep a
Changelog, and versions follow Semantic Versioning.

## [Unreleased]

### Added

- A new chat offers the agent's commands in `/` before it starts: the ones localixd says for the
  folder (`session/options`), or those of a chat already open with the same agent.

### Changed

- When localixd ends on purpose after it greeted (a new version taking over, `localixd stop`),
  the extension connects again at once and quietly instead of reporting a stop and waiting.
- "Restart Daemon" restarts the daemon every window shares (`localixd stop`, then a new start),
  and asks first when chats are running, since they would stop in every window.

### Fixed

- The compact control no longer shows on a chat with nothing in it.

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
