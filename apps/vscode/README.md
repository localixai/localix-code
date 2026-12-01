<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo.svg">
    <img src="assets/logo-light.svg" width="72" height="72" alt="Localix ACP Client">
  </picture>
</p>

<h1 align="center">Localix ACP Client</h1>

<p align="center">
  <strong>Your coding agents in VS Code</strong>
</p>

<p align="center">
  Claude Code, Codex and any ACP agent you added, in a chat beside your code:<br>
  their sessions and history, questions, edits in the editor's own diff view, and usage.<br>
  It talks to <code>localixd</code>, the Localix daemon on your machine, and to nothing else.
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
from dl.localix.ai), and keeps it updated. Until it is in the editors' marketplaces, take the
`.vsix` from the latest [release](../../releases/latest) and run:

```sh
code --install-extension localix-acp-client-<version>.vsix
```

Cursor, Windsurf and other VS Code forks take the same file. The chat opens in the Secondary Side
Bar; `localix.location` moves it to the left or into the panel.

## Working on it

```sh
bun install            # the workspaces and the git hooks
bun run check:static   # every gate and the types, seconds
bun run check          # the gates, then every test
bun run package        # apps/extension/localix-acp-client-<version>.vsix
```

`AGENTS.md` has the layers, the rules and what holds each. In short: the protocol is
`@localix-ai/localixd-sdk`, the daemon's own client, linked locally until it is published
(`bun run build && bun link` in `localixd/sdk`, then `bun install` here); the client is a pure function in
`packages/core` from events to state, view ops and effects; the React ui in `packages/ui` draws a
view model and never sees the wire; `apps/extension` is the only code that touches VS Code or a
process.

To see the ui without VS Code: `bun run --cwd apps/webview dev` serves a page that plays scripted
sessions in the editor's dark and light themes.

A `v*` tag whose version matches `apps/extension/package.json` releases: CI runs `bun run check`,
builds the `.vsix` and attaches it to a GitHub release with the CHANGELOG's section as notes.

## License

MIT.
