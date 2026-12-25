# Security

## Reporting a vulnerability

Please report it privately through
[GitHub's security advisories](https://github.com/localixai/localix-code/security/advisories/new),
never in a public issue. Say what an attacker can do and how to reproduce it. You will get an
answer within a week; a fix goes out as a patch release with credit to you, unless you prefer
otherwise.

Only the latest release is supported.

## What Localix Code can reach

Localix Code is a window (the Mac and Android apps, a browser, the extensions for VS Code and
Chrome, the plugins for Obsidian and Figma) over `localixd`, the daemon that runs your agents on your
machine. The agents run there as you, so scope them as you would a shell.

- **Your devices.** While Remote Access is on, a device signed in to the machine's Localix Account
  may do everything there that you may, a terminal included, and nobody is asked. How to give a
  device less, and how to remove one, is in
  [Security and privacy](https://localix.ai/code/docs/security).
- **What listens.** `localixd` listens on a unix socket for your own programs and, while the relay
  is on, on `127.0.0.1:7787` for pages on this computer, where nothing passes before a device's
  handshake proves it. An MCP bridge listens on one more loopback port, at an address holding a
  random secret, for the tools it gives an agent. A port other machines reach opens only when you
  set one.
- **The relay.** It joins your devices to your machines and passes frames it cannot read. What it
  sees and keeps is in [How the relay works](https://localix.ai/code/docs/relay).
- **The daemon.** What `localixd` accepts and what it keeps is in its own policy,
  [localixd/SECURITY.md](localixd/SECURITY.md).

## What Localix Code for VS Code can reach

The extension runs in your editor as you. It speaks to `localixd`, the daemon on your machine, and
to nothing else: it starts no agent and names none ([docs/typescript.md](docs/typescript.md), rule
S21). What a person is told of it is in [the docs](https://localix.ai/code/docs/vscode#trust-and-privacy); in full:

- **The daemon.** It starts `localixd acp` and speaks the Agent Client Protocol to it over
  standard input and output. What reaches an agent's provider is up to the agent and the daemon you
  configured; the extension adds nothing to it.
- **Network.** It downloads `localixd` from dl.localix.ai when it is missing (with
  `localix.autoInstall` off, only after you press Install) and checks each download's signature.
  It reads dl.localix.ai's `latest` at start and when the window comes to the front, at most every
  six hours; no identifier is sent. It only replaces a daemon it installed under `~/.localixd/bin`.
- **GitHub.** Only when you open GitHub in the `@` list, it uses the editor's own GitHub sign-in to
  read issues and pull requests from api.github.com. The token stays in the editor and is never
  logged; only the text of an issue or pull request you attach reaches an agent.
- **Your files.** It reads what you attach or what you add as context (the selection, a file,
  problems, a terminal's last command, a repository's changes), when you send. An image goes
  as a picture up to 4 MiB, any other file by its path. A code block goes to the cursor, a new file or the terminal, where one line
  is typed and never run; a block of several lines, which a shell would run as they come, is shown
  to you first and goes in only when you press Run.
- **A shell.** One command runs through your login shell, once a run, to find `node`, `npm` and
  `npx`: `$SHELL -lc 'printf %s "$PATH"'`.
- **Telemetry and accounts.** It has none.
