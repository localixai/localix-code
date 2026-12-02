<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo.svg">
    <img src="assets/logo-light.svg" width="72" height="72" alt="Localix Code for VS Code">
  </picture>
</p>

<h1 align="center">Localix Code for VS Code</h1>

<p align="center">
  <strong>Many coding agents at once, in your editor</strong>
</p>

<p align="center">
  Claude Code, Codex and any ACP agent you added, in a chat beside your code:<br>
  their sessions and history, questions, edits in the editor's own diff view, and usage.<br>
  It talks to <code>localixd</code>, the Localix daemon on your machine, and to nothing else.
</p>

<p align="center">
  <a href="https://github.com/localixai/localix-vscode/actions/workflows/ci.yml"><img src="https://github.com/localixai/localix-vscode/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="apps/extension/LICENSE"><img src="https://img.shields.io/badge/license-MIT-black" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/VS%20Code%20%C2%B7%20Cursor%20%C2%B7%20Windsurf-black" alt="VS Code, Cursor and Windsurf">
  <a href="https://buymeacoffee.com/localix"><img src="https://img.shields.io/badge/Buy%20us%20a%20coffee-black?logo=buymeacoffee&logoColor=white" alt="Buy us a coffee"></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="apps/extension/README.md">What it does</a> ·
  <a href="AGENTS.md">Architecture</a> ·
  <a href="apps/extension/CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <img src="assets/window-dark.png" width="860" alt="VS Code with a file of the project open and the chat on the right: the person asked the agent to read three files, the three reads are folded into one line, and the answer links each file by name with its icon">
</p>

<p align="center">
  <a href="assets/model-dark.png"><img src="assets/model-dark.png" width="284" alt="The model picker: effort as one row of steps, Fast mode and Ultracode switches, then the agent's models with a search field, favourites and the current one ticked"></a>
  <a href="assets/context-dark.png"><img src="assets/context-dark.png" width="284" alt="The @ list: the open editor, the working tree's changes, then levels to browse: files and folders, symbols, git, terminals, problems and other chats"></a>
  <a href="assets/activity-dark.png"><img src="assets/activity-dark.png" width="284" alt="The Activity panel of a turn: each read the agent made, one opened to show the file with syntax colours and line numbers"></a>
</p>

## Install

The extension needs `localixd` and installs it on first run if it is missing (the signed build
from dl.localix.ai), and keeps it updated. It is Localix Code in the editor: the same chat over
the same daemon as the Localix Code app, which it does not need. Its id is `localix.code`; until it
is in the editors' marketplaces, take the `.vsix` from the latest
[release](../../releases/latest) and run:

```sh
code --install-extension code-<version>.vsix
```

Cursor, Windsurf and other VS Code forks take the same file. The chat opens in the Secondary Side
Bar; `localix.location` moves it to the left or into the panel.

## Working on it

```sh
bun install            # the workspaces and the git hooks
bun run check:static   # every gate and the types, seconds
bun run check          # the gates, then every test
bun run package        # apps/extension/code-<version>.vsix
```

`AGENTS.md` has the layers, the rules and what holds each. In short: the protocol is
`@localix-ai/localixd-sdk`, the daemon's own client, taken from npm at an exact version; the
client is a pure function in `packages/core` from events to state, view ops and effects; the
React ui in `packages/ui` draws a view model and never sees the wire; `apps/extension` is the only
code that touches VS Code or a process.

To see the ui without VS Code: `bun run --cwd apps/webview dev` serves a page that plays scripted
sessions in the editor's dark and light themes.

A `v*` tag whose version matches `apps/extension/package.json` releases: CI runs `bun run check`,
builds the `.vsix` and attaches it to a GitHub release with the CHANGELOG's section as notes.

## Support

Localix Code for VS Code is free and made by a small lab without investors. If it saves you time, you
can [buy us a coffee](https://buymeacoffee.com/localix).

## Contributing

Start with [AGENTS.md](AGENTS.md): the layers, the rules and the checks, each with its id.

## License

MIT.
