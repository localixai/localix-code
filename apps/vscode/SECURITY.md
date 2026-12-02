# Security

## Reporting a vulnerability

Please report it privately through
[GitHub's security advisories](https://github.com/localixai/localix-vscode/security/advisories/new),
never in a public issue. Say what an attacker can do and how to reproduce it. You will get an
answer within a week; a fix goes out as a patch release with credit to you, unless you prefer
otherwise.

Only the latest release is supported.

## What Localix Code for VS Code can reach

The extension runs in your editor as you. It speaks to `localixd`, the daemon on your machine, and
to nothing else: it starts no agent and names none (`AGENTS.md`, rule S21). From
[`apps/extension/README.md`](apps/extension/README.md), "Privacy":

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
  problems, a terminal's last command, a repository's changes), when you send. Attachments are
  limited to 5 MB each. A code block goes to the cursor, a new file or the terminal, typed and
  never run.
- **A shell.** One command runs through your login shell, once a run, to find `node`, `npm` and
  `npx`: `$SHELL -lc 'printf %s "$PATH"'`.
- **Telemetry and accounts.** It has none.
