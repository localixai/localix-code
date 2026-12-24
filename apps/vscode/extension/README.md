<!-- Made from site/content/docs/vscode.md: change that file, then run `bun run readmes`. -->

# Localix Code for VS Code

Your coding agents beside your code: Claude Code, Codex or any ACP agent, in one chat that knows which file you are in, what is selected and which tests fail. It works in VS Code 1.96 or later and in editors built on it.

The extension downloads and runs localixd, the open-source daemon that starts your agents, on macOS and Linux. It comes from dl.localix.ai, and before anything is placed its release's signature and the build's SHA-256 hash are checked.

![VS Code with cart.ts open and the Localix Code chat on the right, after the agent edited two files and ran the tests](https://raw.githubusercontent.com/localixai/localix-code/main/site/public/shots/vscode.webp)

The agent added a promo code to the cart, ran the tests and lists the files it changed, each with its diff and an Undo.

![Three moments of the chat in VS Code: a new session with what to start with; the @ list with open files, the selection and Git; and the agent asking to run the tests](https://raw.githubusercontent.com/localixai/localix-code/main/site/public/shots/vscode-chat.webp)

A new session offers the lines you selected, `@` attaches what the editor knows, and the agent asks before it runs a command.

## Install

- **VS Code:** [Localix Code on the Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=localix.localix-code), or run `ext install localix.localix-code` in Quick Open (Ctrl+P, Cmd+P on macOS).
- **VS Code-compatible editors:** [Localix Code on Open VSX](https://open-vsx.org/extension/localix/localix-code), or search for Localix Code in the Extensions view.
- **A `.vsix` file:** take `localix-code-<version>.vsix` from the newest `vscode-v` release on [GitHub](https://github.com/localixai/localix-code/releases?q=vscode-v&expanded=true), then run Extensions: Install from VSIX… from the command palette, or `code --install-extension` with the file. An extension installed from a `.vsix` never updates itself, so install it from a marketplace when you can.

Open the chat, then add an agent with the `+` in the model picker: one from the ACP registry, or any ACP agent by the command that starts it. You can sign an agent in there too.

In a remote window (SSH, WSL, a container, Codespaces) the extension and localixd run on the remote machine, where the folder is.

## The editor as context

- The focused file and your selection go with the message as a chip. Press the chip to leave them out.
- `@` attaches open editors, the selection, problems, a terminal's last command and its output, a repository's changes, files, symbols and other chats. Its levels open with a breadcrumb: folders, symbols, Git (changes, the branch against its base, the last 50 commits), terminals, and GitHub issues and pull requests.
- Add to the chat from the editor, the explorer, a tab, a terminal, the Source Control title or the Problems view. Images up to 4 MiB go as pictures, and any other file by its path.
- The editor's Localix Code menu on a selection explains, reviews or writes tests for it. The light bulb offers Fix with Localix on a problem, and so does a failed test in the Test Explorer. Each puts the lines and the ask into the chat, ready to send.

What you attach is read when you send: a selection as its current text, a repository's diff as it is then.

## What the agent can do here

- It sees which file you look at, the lines you selected, and what each terminal runs or how its last command ended. It opens files at a line, starts terminals and types into them, and never closes a file with changes you have not saved.
- It gets the language servers' problems, definitions, references, symbols and types, and can rename a symbol everywhere at once. Problems are of the files as they are after its last edit, the files that use what it changed included.
- It reaches both through a local MCP server on 127.0.0.1, with a token made for the window. `localix.editorTools` turns it off.

## Questions, changes and commits

- The agent's questions take the composer's place and answer from the keyboard: Enter for the main answer, a number for another, Escape to refuse. While no chat is on screen, what waits for you is a count on the chat's badge and in the status bar.
- Edits open in the editor's diff view, a turn's in one multi-file diff, and the explorer marks the files agents changed.
- Paths in an answer open at their lines. A code block goes to the cursor, a new file or the terminal, where it is typed and not run.
- The composer shows the plan, the messages waiting their turn and the subagents at work. The branch and the changed files stand over it.
- The sparkle in the Source Control title writes the commit message from the staged changes, in the repository's style. The agent runs in a mode that only reads, and commits nothing.

A turn ends when it is done or when you stop it. Closing a tab or the editor does not stop an agent.

## Trust and localixd

Agents read, edit and run commands in the folder, so the extension works in a folder you trust. In Restricted Mode it does nothing except offer Trust This Folder….

The download goes into `~/.localixd/bin` with a link at `~/.local/bin/localixd`. The extension looks for a newer release at start and when the window comes to the front, at most every six hours, and restarts localixd when no turn is running. A localixd installed with npm is updated through npm, and one installed another way is left alone. When the download is not possible, localixd runs through `npx`, but never when the release failed its signature or its hash.

`localix.autoInstall` turns the download off: the chat then offers Install and Update buttons. To install localixd yourself:

```sh
curl -fsSL https://dl.localix.ai/install.sh | sh
```

localixd builds exist for macOS and Linux, on arm64 and x64. On Windows the panel says where localixd runs instead of installing it.

Every window shares one localixd, so a chat keeps running when its window closes, and the Mac app, the terminal and VS Code on that machine see the same sessions.

## Remote Access

Remote Access lets your phone and other browsers signed in to the same account reach this computer. It starts off. Turn it on in Settings › Computers › this computer, or with the globe at the right end of the composer's row; while it is on, Open on Your Phone… shows the address to open there and its QR code. Turning it off ends those connections and leaves the editor's own chat as it was.

## Settings

The gear in the chat's title bar holds the account, the computers, the agents, your plans' usage and the chat's own settings, the same in every client of this localixd. The extension's own are in the editor's settings:

| Setting | Default | What it does |
| --- | --- | --- |
| `localix.daemonPath` | empty | Path to the `localixd` binary. Empty: search `PATH`, then `~/.local/bin/localixd`, then `~/.localixd/bin/localixd`. |
| `localix.commitMessage.instructions` | empty | A repository's rules for **Generate Commit Message**, set in its `.vscode/settings.json` to share them with the team: there they win over your own rules, which you set in Settings, under General, for every client. |
| `localix.editorTools` | `true` | Let the agent use this window's tools through a local MCP server: the window itself (files opened in editors, terminals it starts and types into, the workspace's Git and problems), problems, definitions, references, types and symbols from the language servers, and the tools other extensions offer. Sessions opened after a change get the new list. |
| `localix.autoInstall` | `true` | Download and install localixd, the local daemon, when it is missing or out of date. Each download is checked against the release signature. |
| `localix.location` | `right` | Where the chat view is placed. It moves when this changes; a view you drag yourself stays where you put it. |
| `localix.openInEditorOnStart` | `false` | Open the chat as an editor tab beside the current one when the editor starts, instead of showing the view. |

## Commands

Each is in the command palette under Localix Code.

| Command | What it does |
| --- | --- |
| New Session | Opens the chat on a new session |
| Open Chat in Editor | Opens a chat in an editor tab |
| Session History | The sessions on this machine |
| Move Chat… | Moves the chat to the right, the left or the panel |
| Focus Chat | Ctrl+Cmd+L on macOS, Ctrl+Shift+Alt+L elsewhere |
| Add Selection to Chat | Ctrl+Cmd+K on macOS, Ctrl+Shift+Alt+K elsewhere |
| Explain, Review, Write Tests | The selection and the ask, into the composer |
| Add Terminal Output to Chat | The terminal's last command and its output |
| Add Changes to Chat, Review Changes | A repository's changes, alone or with the ask to review them |
| Add Problems to Chat, Fix Problems | The workspace's problems, alone or with the ask to fix them |
| Generate Commit Message | Writes the message for the staged changes into the commit box |
| Settings, Agents…, Computers… | Settings, on its list or straight on a section |
| Restart Daemon | Restarts the localixd every window shares; asks first while chats run |
| Install localixd | Downloads the latest localixd, checks it and installs it |
| Show Logs, Open Daemon Settings | The extension's log, and its settings in the editor |

## Privacy

The extension has no telemetry and talks to the localixd it starts on your machine. Besides that it reaches the network for two things:

- dl.localix.ai, to install localixd and to see whether a newer one exists. No identifier is sent.
- api.github.com, when you open GitHub in the `@` list, with the editor's own GitHub sign-in. The token stays in the editor; only the text of an issue or pull request you attach reaches the agent.

A Localix Account is optional and is used only for Remote Access. What an agent sends its provider is up to that agent.

---

[This page in the docs](https://localix.ai/code/docs/vscode) · [Changelog](https://github.com/localixai/localix-code/blob/main/CHANGELOG.md) · [MIT License](https://github.com/localixai/localix-code/blob/main/LICENSE)
