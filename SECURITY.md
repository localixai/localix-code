# Security

## Reporting a vulnerability

Please report it privately through
[GitHub's security advisories](https://github.com/localixai/localix-code/security/advisories/new),
never in a public issue. Say what an attacker can do and how to reproduce it. You will get an
answer within a week; a fix goes out as a patch release with credit to you, unless you prefer
otherwise.

Only the latest release is supported.

## What Localix Code can reach

Localix Code has no approval prompt of its own: the agent's permission to use the window is the
approval. Allowing it lets an agent open pages, run scripts in them and start programs as you.
The README's Security section has the full list; the main facts:

- It takes commands only on a unix socket (0600) in a 0700 directory, and serves only the user's
  own processes. Nothing listens on the network; the one TCP port is on the loopback, open while
  a page served from disk is open.
- Pages are untrusted: only `http` and `https` load, plus the project's files served on loopback
  under an unguessable prefix, with no dot-files and nothing outside the project.
- An agent never types a password: a sign-in is the person's, asked for in the window.
- A terminal an agent opens runs with the agent's environment.

## What Localix Code for VS Code can reach

The extension runs in your editor as you. It speaks to `localixd`, the daemon on your machine, and
to nothing else: it starts no agent and names none ([docs/typescript.md](docs/typescript.md), rule
S21). What a person is told of it is in [the docs](https://localix.ai/code/docs/vscode#privacy); in full:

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
