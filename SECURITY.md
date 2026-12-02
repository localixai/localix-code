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
- Passwords an agent should not see are saved secrets in `~/.config/llxcode/secrets/` (0600); the
  agent sees only their names. A key an answer would carry is shown to the agent as
  `[hidden: GitHub token]`.
- A terminal an agent opens runs with the agent's environment.
