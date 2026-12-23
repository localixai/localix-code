# Localix Code for VS Code

Your coding agents in the editor. Localix talks to `localixd`, the Localix daemon on your
machine, which puts every agent you added (Claude Code, Codex, any ACP agent) behind one
endpoint. The extension gives them one chat in the sidebar or an editor tab, with the session
list, history, permissions and plan usage the daemon keeps.

**It downloads and runs a program.** On first run, when no `localixd` is found, the extension
downloads it from `dl.localix.ai` and installs it: `localixd` is Localix's open-source daemon, a
native binary that runs on your machine and starts your agents. Each release's `SHA256SUMS`
carries a signature that is checked against the release key (with `ssh-keygen`), and the build
must match its SHA-256 and print its version before anything is placed; details under "What you
need". `localix.autoInstall` turns the download off. macOS and Linux (arm64 and x64); Windows is
not supported yet.

It works in VS Code 1.96 and later and in VS Code-compatible editors via Open VSX.

![VS Code with cart.ts open and the Localix Code chat on the right, after the agent edited two files and ran the tests](https://raw.githubusercontent.com/localixai/localix-code/main/assets/vscode-dark.png)

![The chat in a VS Code side bar, four moments: a new chat with what to start with and its keys; a message with three attachments over the field; an answer with its code, the two files it changed and the replies it suggests; and the agent asking a question with numbered choices](https://raw.githubusercontent.com/localixai/localix-code/main/assets/vscode-chat-dark.png)

## Install

- **VS Code:** [Localix Code on the Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=localix.localix-code),
  or `ext install localix.localix-code` in Quick Open (Ctrl+P, Cmd+P on macOS).
- **VS Code-compatible editors:** [Localix Code on Open VSX](https://open-vsx.org/extension/localix/localix-code),
  or search for Localix Code in the Extensions view.
- **A `.vsix`:** take `localix-code-<version>.vsix` from the newest `vscode-v` release on
  [GitHub](https://github.com/localixai/localix-code/releases?q=vscode-v&expanded=true), then
  **Extensions: Install from VSIX…** in the command palette, or `code --install-extension` with
  the file. An extension installed from a `.vsix` never updates itself: install it from a
  marketplace once, and it updates there.

In a Remote-SSH, WSL, Dev Containers or Codespaces window the extension and the daemon run on
the remote machine, where the folder is; `localixd` is installed there.

Agents read, edit and run commands in the folder, so the extension works in a folder you trust.
In one you have not (the editor's Restricted Mode) the chat says so and offers **Trust This
Folder…**, and every command says the same; it does nothing else there: `localixd` is neither
looked for, downloaded nor started, and no setting of the folder is read. Once you trust the
folder the chat starts in the same window.

## What you need

`localixd`, the local daemon, on the same machine (macOS or Linux). On first run, when none is
found, the extension downloads it from dl.localix.ai and installs it: the release's `SHA256SUMS`
must carry the release key's signature (checked with `ssh-keygen`), the build must match its
hash and print its version before anything is placed. It goes to `~/.localixd/bin` with a link
at `~/.local/bin/localixd`, as the install script places it. The extension looks for a newer release at start, when the window comes to the front (at most
every six hours) and when the daemon starts with another version; it installs it beside the old
one and restarts the daemon when no turn is running. An install brings the latest release, never
older than the daemon the extension is built for. The two sides agree on a protocol number from a
window each serves, so a newer daemon works with an older extension; a daemon older than that
window is updated at once, and one past the extension's asks you to update the extension. It only ever replaces a daemon it installed (under `~/.localixd/bin`).

Every window shares one daemon (localixd 0.1.1 and later): the first start runs it in the
background and every window joins it, so agents start once for all windows and a chat keeps
running when its window closes. An update takes over once no chat is running.

On a system the release has no build for (Windows, for now), the panel says where localixd
runs and links to its page instead of installing or retrying.

A daemon installed with `npm install -g localixd` is updated through npm; `npx localixd` runs it
without installing when the download is not possible, when there is no `ssh-keygen` to check the
release with, and in an editor that runs as root. npm's copy is not checked against the release
key. It never runs when the release failed its signature or its hash or when you cancelled the
install, and the version it runs is never older than the one the extension is built for (on Windows
through the `node` beside `npx.cmd`, running npm's own script, since Node starts a `.cmd` only
through a shell). To find `node`, `npm` and `npx` from an editor opened from the Dock, the
extension reads your login shell's `PATH` once a run (the one command it runs through a shell,
`$SHELL -lc 'printf %s "$PATH"'`).

`localix.autoInstall` turns this off: the chat then shows an Install button, and a newer release
is offered with an Update button. To install it yourself:

```sh
curl -fsSL https://dl.localix.ai/install.sh | sh
```

Then add an agent to the daemon (`localixd harnesses` lists what it found). The extension never
starts an agent itself: it starts `localixd acp` and speaks the Agent Client Protocol to it over
standard input and output. When `localixd serve` is already running, `acp` joins it, so the
editor, the terminal and other clients share the same sessions.

## Features

- A chat in the activity bar, and as many chats in editor tabs as you like
  (**Localix: Open Chat in Editor**, or the button on a session).
- Every session the daemon knows, from any agent and any folder, with its history.
- **Manage Agents** (the `+` in the model picker): the agents on this machine and the ACP
  registry's; add one from the registry or any ACP agent by the command that starts it (Add by
  command), remove one added either way, or sign one in, without a terminal.
- Permission questions and agent questions answered in the composer's place, with the keyboard:
  Enter for the main answer, Escape to refuse, numbers for options. A set of questions goes one
  step at a time, with several answers where the agent allows them and an answer of your own.
  When a chat is on screen but not that session, a notification takes you there. While no chat
  is on screen, a question that waits or a turn that ended is a count on the chat's badge and in
  the status bar, cleared when you open a chat; there is no pop-up for it.
- Escape stops the agent's turn while the field is empty, as the Stop button does. A reply that
  failed says why and offers Retry once, which sends the same message again.
- Strips in the composer's top: the plan, queued prompts (Send now stops the turn for the first,
  Merge makes one message of all that wait, Edit takes one back into the field; after a stop the
  queue waits for Resume), the subagents of the turn as a tree
  (what each is doing, its steps and time, Stop), and the work left running in the background.
  A subagent opens in the chat's place, with a trail back up and its task and report. A
  subagent that runs as its own session (ACP v2) shows the same way, and its questions come to
  the chat.
- Over the composer, the repository's branch with the commits to push and pull, and how many
  files changed: the branch opens the editor's branch picker, the changes its Source Control.
- `@` to attach context: open editors, the selection, problems, a terminal's last command and
  its output, a repository's changes, recent files; typing searches files, folders, symbols and
  chats. Kind rows open levels you browse with a breadcrumb: Files & Folders (folder by folder),
  Symbols, Git (working and staged changes, the branch against its base, the last 50 commits,
  changed files), Terminals, Problems, Chats, and GitHub issues and pull requests.
  **Add Context…** opens the same levels in the editor's own picker, with images from disk.
- Context is read when you send: a selection as its current text, problems as
  `file:line:col` lines, a terminal's last command (needs shell integration), a repository's
  diff from localixd.
- The project's files and Git are localixd's: an agent's edit shown as a diff, a link in the
  chat, a picked image, the `@` list's folders and search, the branch and changes over the
  composer and the commit message's diff are read through the daemon; the extension reads no
  file and runs no git of its own. A path outside the workspace and the chats' folders is
  neither read nor written, and the editor says so.
- The focused editor and its selection are offered as context (Settings, General: Offer What’s
  Open as Context).
- Add to the chat from the editor (selection, file), the explorer (files and folders), a tab,
  the terminal, the Source Control title and the Problems view. The light bulb offers
  **Fix with Localix** on problems and **Ask Localix about This** on a selection.
- Ask from where the code is: the editor's **Localix Code** menu on a selection explains,
  reviews or writes tests for it, and a failed test's message in the Test Explorer offers
  **Fix with Localix**. Each puts the lines and what to do into the chat, ready to send.
- The sparkle in the Source Control title writes the commit message from the staged changes
  (every change when none is staged), in the repository's style. It runs in a mode of the
  agent's that only reads (Plan, or a read-only one) and commits nothing; an agent with no such mode
  is not asked, and you are told. The chat it took is deleted after. Your own rules (Conventional
  Commits, a language, a ticket from the branch) go in Settings, under General, for every client; a
  repository's `.vscode/settings.json` can set `localix.commitMessage.instructions` for the team,
  and that one wins in it.
- **Settings** (the gear in the chat's title bar) holds the account, the machines with the
  daemon every client speaks to (its version and state with Restart, Logs and its settings
  file), its agents, the plans' usage and the chat's own settings; the title bar's More opens it
  straight on Computers… or Agents…. Starred models, recent models and the chat's
  settings are kept by localixd, so they are the same in every client of it: VS Code, the app,
  Chrome and the phone.
- The agent works this window through the `window` tool the app's agents have: it lists the
  workspace (folders, branch, files uncommitted, problems) and what is open (the file you look at
  with the lines you selected, what each terminal runs or how its last command ended), opens a
  file at a line or a terminal with its program, types into a terminal and reads what it shows,
  and closes what it opened. A command it runs answers as it ends, with its output as you see it
  and its exit code. A file with changes you have not saved is said to be so, and never closed.
- The agent uses the editor's own knowledge of the code: a local MCP server gives it the
  problems, definitions, implementations, references, hover text, a file's outline and the
  workspace's symbols the language servers know, a rename everywhere at once, and the tools
  other installed extensions declare (`localix.editorTools`). Problems are those of the files as
  they are after its last edit, the files that use what it changed included. It listens on
  127.0.0.1 with a token made for the window.
- Paths in the chat open in the editor at their lines; code blocks go to the cursor, a new file
  or the terminal (typed, not run; a block of several lines is shown and asked about first, since
  a shell runs its lines as they come).
- Attach files and images (up to 4 MiB each).
- An agent's file edits open in the editor's diff view, a turn's in one multi-file diff, and
  the files agents changed in open sessions are marked in the explorer.
- Long work shows in the editor's own progress: installing or updating localixd is a
  notification with its share (the download by its bytes) and a Cancel; an update that goes by
  itself, and a commit message being written, show in the status bar or the Source Control view.
  A failure is one message with its button (Retry, Install from a Terminal), shown once.
- The status bar shows, compactly, the daemon's state as an icon, sessions running, questions
  waiting, agents that finished while no chat was on screen and the fullest plan window's figure; its tooltip says the rest. It never fills with
  colour: its text turns the theme's warning or error colour when something needs you. A click
  opens the chat.
- A turn ends only when you cancel it. Closing a tab or the editor does not stop an agent.

## Commands

| Command                                   | What it does                                                                 |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| Localix Code: New Session                 | Opens the chat on a new session                                              |
| Localix Code: Open Chat in Editor         | Opens a chat in an editor tab                                                |
| Localix Code: Session History             | Opens the list of sessions on this machine                                   |
| Localix Code: Add Selection to Chat       | Puts the selected lines into the composer                                    |
| Localix Code: Explain                     | The selection and "explain this code" into the composer                      |
| Localix Code: Review                      | The selection and "review this code" into the composer                       |
| Localix Code: Write Tests                 | The selection and "write tests for this code" into the composer              |
| Localix Code: Add File to Chat            | Puts the file or folder into the composer                                    |
| Localix Code: Add Terminal Output to Chat | Puts the terminal's last command and its output into the composer            |
| Localix Code: Generate Commit Message     | Writes the commit message for the staged changes into the commit box         |
| Localix Code: Add Changes to Chat         | Puts a repository's changes (and staged changes) into the composer           |
| Localix Code: Add Problems to Chat        | Puts the workspace's problems into the composer                              |
| Localix Code: Focus Chat                  | `Ctrl+Cmd+L` on macOS, `Ctrl+Shift+Alt+L` elsewhere                          |
| Localix Code: Move Chat…                  | Moves the chat to the right, the left or the panel (sets `localix.location`) |
| Localix Code: Settings                    | Opens Settings (account, computers, agents, plan usage and chat settings)    |
| Localix Code: Computers…                  | Opens Settings directly on Computers and localixd                            |
| Localix Code: Agents…                     | Opens Settings directly on Agents                                            |
| Localix Code: Restart Daemon              | Restarts the daemon every window shares; asks first while chats are running  |
| Localix Code: Install localixd            | Downloads the latest `localixd`, checks its signature, installs it           |
| Localix Code: Show Logs                   | The "Localix" output: the daemon's messages and the extension's              |
| Localix Code: Open Daemon Settings        | The settings below                                                           |
| Localix Code: Buy Us a Coffee             | Opens the lab's tip page; also the cup, last icon of the chat's title bar    |

## Settings

| Setting                              | Default | What it does                                                                                                                                                                                                                                    |
| ------------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `localix.daemonPath`                 | empty   | Path to `localixd`. Empty: search `PATH`, then `~/.local/bin/localixd`, then `~/.localixd/bin/localixd`.                                                                                                                                        |
| `localix.commitMessage.instructions` | empty   | Your rules for Generate Commit Message, over the repository's own style: a convention, a language, a ticket from the branch name.                                                                                                               |
| `localix.editorTools`                | `true`  | Give the agent this window's tools through a local MCP server: the window itself (files, terminals, the workspace's Git and problems), the language servers' problems, definitions, references, types and symbols, and other extensions' tools. |
| `localix.location`                   | `right` | Where the chat view goes: `right` (Secondary Side Bar), `left` (Primary Side Bar) or `panel`. It moves when this changes; a view you drag stays put.                                                                                            |
| `localix.openInEditorOnStart`        | `false` | Open the chat as an editor tab beside the current one on start, instead of the view.                                                                                                                                                            |
| `localix.autoInstall`                | `true`  | Download and install `localixd` when it is missing or out of date, each download checked by its signature.                                                                                                                                      |

## Privacy

The extension sends nothing anywhere except to the `localixd` process it starts on your
machine, with these exceptions. It downloads `localixd` from dl.localix.ai when it is missing
(with `localix.autoInstall` off, only after you press Install), and reads dl.localix.ai's
`latest` at start and when the window comes to the front (at most every six hours) to see whether a newer one exists; no identifier is sent.
And one you start yourself: when you open GitHub in the `@` list, it uses
the editor's own GitHub sign-in to read issues and pull requests from api.github.com. The token
stays in the editor, is never logged and never reaches an agent; only the text of an issue or
pull request you attach does. It has no telemetry; a Localix Account is optional and used only
when you turn on Remote Access. What reaches an agent's provider is up to the agent and the daemon
you configured; the extension adds nothing to it.

## Support

Localix Code for VS Code is free and made by a small lab without investors. If it saves you time, you
can [buy us a coffee](https://buymeacoffee.com/localix).

## License

MIT
