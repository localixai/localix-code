# VS Code

The work session's chat beside your code, in VS Code 1.96 or later and in editors built on it. The extension runs localixd on the machine where the folder is and gives the agent what the editor knows of the code.

> [!TABS] Walkthrough
> #### Editor
> Open Localix Code beside the cart file and ask Claude Code to add a discount.
>
> [![The cart file open beside the Localix Code panel in VS Code](../../public/shots/vscode.webp)](../../public/shots/vscode.webp)
> #### Chat
> In this retry example, the agent reports a failing test. Review the changed files and ask it to fix the failure.
>
> [![Four VS Code panel states including a failed test and a follow-up question](../../public/shots/vscode-chat.webp)](../../public/shots/vscode-chat.webp)

## Install

- **VS Code:** [Localix Code on the Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=localix.localix-code), or run `ext install localix.localix-code` in Quick Open (Ctrl+P, Cmd+P on macOS).
- **VS Code-compatible editors:** [Localix Code on Open VSX](https://open-vsx.org/extension/localix/localix-code), or search for Localix Code in the Extensions view.
- **A `.vsix` file:** take `localix-code-<version>.vsix` from the newest `vscode-v` release on [GitHub](https://github.com/localixai/localix-code/releases?q=vscode-v&expanded=true), then run Extensions: Install from VSIX… from the command palette, or `code --install-extension` with the file. An extension installed from a `.vsix` does not update itself, so install it from a marketplace when you can.

In a remote window (SSH, WSL, a container) the extension and localixd run on the remote machine, where the folder is.

## localixd

On first run, when no localixd is found, the extension downloads it from dl.localix.ai. It checks the release's signature and the build's checksum before it places anything, into `~/.localixd/bin` with a link at `~/.local/bin/localixd`. It looks for a newer release at start and when the window comes to the front, at most every six hours, and restarts localixd when no turn is running.

`localix.autoInstall` turns the download off: the chat then offers Install and Update buttons. localixd builds exist for macOS and Linux, on arm64 and x64. On Windows the panel says where localixd runs instead of installing it.

Every window shares one localixd, so a chat keeps running when its window closes, and the Mac app, the terminal and VS Code on that machine see the same sessions.

## Remote Access

Remote Access lets your phone and other browsers signed in to the same account reach this computer. It starts off. Turn it on in Settings › Computers › this computer, or with the globe at the right end of the composer's row; while it is on, Open on Your Phone… shows the address to open there and its QR code. Turning it off ends those connections and leaves the editor's own chat as it was.

## The editor as context

- The focused editor and its selection are offered as the message's context.
- `@` attaches open editors, the selection, problems, a terminal's last command and its output, a repository's changes, files, symbols and chats.
- The editor's Localix Code menu on a selection explains, reviews or writes tests for it, and a failed test in the Test Explorer offers Fix with Localix. Each puts the lines and the ask into the chat, ready to send.
- The agent gets the language servers' problems, definitions, references and symbols through a local MCP server on 127.0.0.1, with a token made for the window. Problems are of the files as they are after its last edit, the files that use what it changed included. It can rename a symbol everywhere through the language server.
- The agent sees which file you look at and the lines you selected, and what each terminal runs or how its last command ended.

## Changes and commits

An agent's edits open in the editor's diff view, a turn's in one multi-file diff, and the explorer marks the files agents changed. The sparkle in the Source Control title writes a commit message from the staged changes and commits nothing.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `localix.daemonPath` | empty | Path to localixd. Empty searches `PATH`, then `~/.local/bin`, then `~/.localixd/bin`. |
| `localix.autoInstall` | `true` | Download and update localixd when it is missing or out of date. |
| `localix.editorTools` | `true` | Give the agent the window's and the language servers' tools. |
| `localix.location` | `right` | Where the chat goes: `right`, `left` or `panel`. |
| `localix.openInEditorOnStart` | `false` | Open the chat as an editor tab on start. |
| `localix.commitMessage.instructions` | empty | Your rules for commit messages in this workspace. |

The extension's [README](https://github.com/localixai/localix-code/blob/main/apps/vscode/extension/README.md) lists every command.
