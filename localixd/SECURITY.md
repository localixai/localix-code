# Security

## Reporting a vulnerability

Please report it privately through
[GitHub's security advisories](https://github.com/localixai/localix-code/security/advisories/new),
never in a public issue. Say what an attacker can do and how to reproduce it. You will get an
answer within a week; a fix goes out as a patch release with credit to you, unless you prefer
otherwise.

Only the latest release is supported.

## What localixd can reach

localixd runs as you, on your machine, and reaches your files and the agents you added. What it
accepts is decided by the daemon, not by an agent and not by a client (`AGENTS.md`, rules S1 to S8).

- **Files and folders.** A session's folder, and the root of a files or git request, is an
  absolute path to a folder that exists; anything else is refused. The daemon's own folder is
  nobody's to read or change through a session or a files or git request, in a folder above it
  too (S2).
- **Repositories.** Git requests run your own git, with your config and the repository's. No files
  request writes in a git folder, a `.git` or one of another name known by what it holds, and git
  starts no file monitor the config names. Filters, and the hooks of a commit, a checkout or a
  push, do run: open a folder whose `.git` someone else prepared as you would run git in it.
- **Agents.** Each agent runs as a process of its own, in its own process group, started with
  literal arguments and never through a shell. It gets its base environment plus the variable
  names its definition passes. The daemon offers it no file system and no terminal of a client.
  The group is stopped with everything it started (S3).
- **Devices.** Every connection is a device named by its credential: the Unix socket is `local`,
  and a token, a ticket or a browser's key names the others. Every request is checked against that
  device's grant in `access.toml`, read anew each time. A device without `mcp.local` may not name
  a program to run here, a stdio MCP server or an agent added by its command, nor an MCP server at
  a loopback or private address; one without `agents.login` may not sign an agent in (S1).
- **Devices of your account.** With remote access on, a machine lets in every device signed in to
  its own Localix Account, by default as `owner` with a terminal, and asks nobody. The relay vouches
  for the account of each end, so a relay that lied could attach a device of its own.
  `[defaults] account_profile` in `access.toml` gives such devices less, and
  `[relay] admission = "log"` in `daemon.toml` lets in only devices approved into the account's
  trust log ([docs/trust.md](docs/trust.md#by-account)).
- **Its own files.** The daemon's folder (`~/.localixd`, or `LOCALIXD_HOME`) is 0700. The store,
  the socket, the keys, the tokens and the logs are 0600 (S4).
- **Conversations.** Sessions stay with the agents. The daemon stores only its id map, the titles
  people gave and each agent's last options, never a conversation (D5).
- **The log.** It stays on the machine and holds ids, names and numbers, never a prompt or a
  reply; a field named like a secret is written `[redacted]` (S7).
- **Network.** The link to a service you name is an outbound connection, end-to-end encrypted
  with Noise; the service relays bytes it cannot read, and the machine opens no port for it. While
  the relay is on and no TCP port is set, `serve` listens on `127.0.0.1:7787` for `/v1/local`
  alone, where a page is admitted by the same end-to-end handshake as through the relay;
  `[listen] local = false` in `daemon.toml` closes it. An MCP bridge listens on one more
  loopback port, at an address holding a random secret, for the tools a client gives its chats.
  Registry, pairing and npm packages come over HTTPS.
- **Credentials and usage.** The daemon reads no credential, keychain or provider endpoint of an
  agent. Usage is what the agent sends in its own messages (S8).
- **Releases.** A release's `SHA256SUMS` is signed with a key whose public half is in
  `install.sh`, and `install.sh` checks the signature and each file before it installs.
