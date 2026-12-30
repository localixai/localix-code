<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo.svg">
    <img src="assets/logo-light.svg" width="72" height="72" alt="localixd">
  </picture>
</p>

<h1 align="center">localixd</h1>

<p align="center">
  <strong>The unified interface for coding agents</strong>
</p>

<p align="center">
  localixd runs on your machine and puts all your coding agents behind one endpoint. Add Claude Code, Codex, OpenCode or any other ACP agent, and each one runs with the sign-in and plan you already have. Connect from an editor on the same machine, or from a phone, a browser or another of your machines anywhere, through the Localix relay, over a link encrypted end to end. One small binary for macOS and Linux.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/localixd"><img src="https://img.shields.io/npm/v/localixd?color=black&label=npm" alt="npm version"></a>
  <a href="https://github.com/localixai/localix-code/releases?q=localixd-v&expanded=true"><img src="https://img.shields.io/badge/releases-GitHub-black" alt="GitHub releases"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-black" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/macOS%20%C2%B7%20Linux-black" alt="macOS and Linux">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#why-localixd">Why</a> ·
  <a href="#use-it-from">Use it from</a> ·
  <a href="#documentation">Docs</a> ·
  <a href="#building-from-source">Building from source</a>
</p>

<p align="center">
  <img src="assets/diagram.svg" width="880" alt="An editor on the machine connects to localixd over ACP; a phone and a browser connect through the relay over an encrypted link; behind localixd run Claude Code, Codex, OpenCode and any other ACP agent">
</p>

## Quick start

**1. Install** on macOS, Linux or Android (in [Termux](https://termux.dev)):

```sh
curl -fsSL https://dl.localix.ai/install.sh | sh
```

It starts the daemon (`localixd serve --detach`, which returns once the daemon answers), signs the
computer in to your Localix Account in the same run, and says how to turn remote access on
(`localixd remote on`) ([Running](docs/running.md#install)). Or with Node 18 or newer, the same executable from npm:

```sh
npx localixd --version   # runs it without installing
npm i -g localixd        # installs the localixd command
```

What the script checks and where it puts things: [Running localixd](docs/running.md#install).

**2. Your agents are ready.** When `claude`, `codex` or `amp` is on your PATH, the daemon
installs its ACP adapter itself and keeps it at the registry's version (`npm install -g`; with a
Node.js of its own in `~/.localixd/node` when you have none), telling your client each step, and
an agent that speaks ACP by itself is found where it is, also when you install it while the
daemon runs. When launched outside a shell (by a browser native messaging host, `launchd`, or an
app), the daemon reads your login shell's `PATH` and environment once at start (bounded) so user
tool directories and version managers are found, and reports any harness whose runtime is still
missing instead of silently dropping its sessions. To add another:

```sh
localixd harness available        # every agent the ACP registry lists
localixd harness add claude-acp   # one of them
```

A client can do the same, and sign a harness in, without a terminal: see the
[protocol](docs/protocol.md#signing-a-harness-in). Sign-in is ACP's own, the same for
every agent and every client: an agent that signs in in a terminal is opened in a terminal the
daemon keeps, which the client that opened it alone can show and type into, by the way that
suits where that client is (a browser on this machine, a code typed on a phone or another
computer, as the agent's definition declares); one with no browser of its own (on a server, in a
container) asks the client for a link to open and a code to type; a client that gives up cancels the sign-in, and the
daemon cancels it at the agent. It can also add any ACP agent by
its command, one the registry does not list, which the daemon writes into your
`~/.localixd/harnesses.toml` with your comments kept, and take it away again.

Each adapter drives the CLI you already installed and signed in to (`claude`, `codex`).
`localixd harness check claude-acp` starts it once and makes a session to show it works.

**3. Connect a client.** On the same machine, give any ACP client that takes an agent command the
command `localixd` and the arguments `["acp"]`. The first one starts the daemon (`localixd serve`)
in the background, and every editor window and script after it shares that one: the same
sessions, the same agent processes, and a turn that goes on when the window that started it
closes. A message sent while an agent works waits in the chat's queue on the machine, in view of
every client, and goes when the turn ends, with no window open too
([protocol](docs/protocol.md#_ailocalixqueueput-queueget-queueremove-queuenow-queueresume)). A daemon left running from an older install is replaced by the first newer `acp` that
reaches it while it runs nothing; while it holds a turn or a terminal it is kept, and the client
is told (`ai.localix/outdated`) so the person can restart it. Each agent is asked once, before any chat, what it offers (its models, modes and
commands), so a client's model menu lists every agent's models from the start. A chat enters the
session list at its first message. A chat left empty stays out of history, after a restart too. The list holds only
the chats the daemon made for its clients, never an agent's sessions begun elsewhere, nor what an
application asks an agent for itself: a question that is gone with it, or a dialog it goes on with the
next time it runs, which the programs of this machine alone can open
([protocol](docs/protocol.md#system-sessions)). A
reconnecting client reads the list again (or asks `_ai.localix/sessions/since` for what changed
since its cursor). A client opens a chat with its newest turns in the answer itself
(`replayFrom` `_ai.localix/page`), or only what came after the cursor it holds, and every live
update follows that answer, so nothing between the two is lost or sent twice.
An agent's process starts as a client opens a new chat in it and stops after ten minutes nobody uses it
(`[harnesses] idle_minutes` in `daemon.toml`). `localixd stop` ends the daemon; an
update ends it once no turn and no terminal's program is running, and the next client starts the new
version (one with remote access on, or started by `serve --detach`, runs it itself), which
carries the daemon's file forward to its format and keeps a copy of the old one beside it
([running](docs/running.md#the-stores-format)). To reach the machine from a phone, a browser or another machine of yours, sign it in to
your Localix Account, turn remote access on and keep `serve` running: it links to the relay while
signed in. Every device signed in to the same account reaches it, with no code and no approval;
remote access off, the machine stays in the account's list, shown as off. A machine that should
let in only the devices a person approved says `[relay] admission = "log"` and uses the account's
trust log, which the devices sign and the relay only stores ([trust log](docs/trust.md)):

```sh
localixd serve --detach
localixd login
localixd remote on
# on the other machine, the same three; then from either:
localixd machines
localixd acp --machine <device>
```

## Why localixd

- **One endpoint for every agent.** A client connects to one ACP agent and works with all of
  yours. Adding an agent never changes the client, which learns only a name and an icon to show.
- **Your machine, your sign-ins.** The agents run as you, with the logins and plans you already
  pay for. Sessions stay where each agent keeps them, and the daemon stores no conversation, only
  a message that waits its turn.
- **Any device, encrypted end to end.** A phone or a browser reaches the machine through a relay
  that carries bytes it cannot read. The daemon dials out to the relay while the machine is signed
  in, so the machine needs no open port for it.
- **Access per device.** Each device has a grant of its own: the folders and agents it may see,
  what it may do and what it must ask for. A grant is read on every call, and a revoked device
  loses its connections at once, with nothing that waited for them still sent. A device of your
  account that the machine lets in by account has the owner's role and a terminal, narrowed from
  any client that manages devices; only a client the relay says signed in to your account is let
  in so, never a guest that only knows the machine's id; by the log it gets nothing until that machine gives it a role,
  at approval or later. One revoked there stays out until you allow it again. A client that
  stops reading is closed once it falls a bounded way behind, so it neither holds the others nor
  grows the daemon's memory.
- **The machine's devices on any of yours.** A virtual machine, an emulator or a simulator that
  [twin](https://localix.ai/twin) runs on the machine (downloaded when you first ask) is listed, made, started and stopped, and its live
  screen is seen and touched from where you are, for a device that may run a shell here
  ([docs/protocol.md](docs/protocol.md)).
- **Terminals that follow you.** An agent's own interactive program, its terminal sign-in, or
  your shell (on this machine, or where a grant allows it) runs in a terminal the daemon keeps:
  open it on the laptop, attach from the phone, and the screen is the same: the daemon keeps it
  and sends each client what changes, with the title, folder, bell, notes and status its program
  reports, the process in front, and in zsh and bash where each command starts and ends. An
  agent's tool reads one without viewing it: its text, its screen, and a wait for a text, a
  prompt or a command's end. Sixteen run at once (`daemon.toml` sets it); one whose program ended
  holds no place, and one past the limit is refused saying so (`-32015`).
- **Speak in place of typing.** A client sends what its microphone hears, or asks for the one of the
  machine, and gets the words back as you say them. They are heard on the machine, by localixd itself, with
  packs of languages you add; no sound and no word leaves it or is kept. It can answer aloud too, by a
  woman's or a man's voice, in some thirty languages, worked out on the machine
  ([docs/protocol.md](docs/protocol.md)).
- **Your client's own tools.** A client can serve an MCP server itself, a browser's tools say,
  and every agent that takes `http` MCP servers reaches it as a server on this machine (one that
  takes only `stdio` ones starts its chat without it); while the client is closed, the agent is
  told so and its turn goes on. Localix Code for Chrome also serves the machine's browser, which
  the person's other programs here (the desktop app) drive with one call each
  ([protocol](docs/protocol.md#_ailocalixbrowserserve-and-browsercall)); a phone never can.
- **One small binary.** A single Rust executable with nothing else to install, and it stays quiet
  at rest.

## Use it from

| From                             | How                                                                                            | Read                                                                                  |
| -------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| an editor or any ACP client here | `localixd acp` speaks ACP on stdin and stdout, through the one `serve`, started when none runs | [Running](docs/running.md#running-it)                                                 |
| Chrome on this machine           | Localix Code for Chrome starts `localixd` itself: `install.sh` runs `localixd browsers`, which lets that extension, and any other `--extension <id>` names, start it from each Chromium browser here (native messaging, the device `local`) | [Protocol](docs/protocol.md#a-browser-on-this-machine) |
| a phone, a browser or another machine, anywhere | `localixd login` signs the machine in and `localixd remote on` lets the account's devices reach it, `localixd serve` keeps its link to the relay open; by the log a phone or a browser pairs once by a code from `localixd devices add` (on the network door, `[listen] door`, or through the relay), another machine joins the account's trust log by one, `localixd acp --machine` reaches it | [Link](docs/link.md#commands), [Pairing from anywhere](docs/link.md#pairing-from-anywhere), [Trust log](docs/trust.md), [Devices](docs/devices.md#another-machine-of-yours) |
| a program on your network        | `localixd serve --listen 0.0.0.0:7787 --allow 192.168.1.0/24 --insecure`: a TCP port for the addresses you name (tokens in plain `ws://` until the encrypted password login comes) | [Running](docs/running.md#where-serve-listens) |
| your own client or relay         | ACP v2 or v1 with the `_ai.localix/*` extension; a relay carries sealed frames it cannot open  | [Quick start](docs/quickstart.md), [Protocol](docs/protocol.md), [Link](docs/link.md) |
| a client in TypeScript           | `@localix-ai/localixd-sdk`: the protocol typed and checked, over stdio, the socket or your own transport | [SDK](docs/sdk.md), [sdk/README.md](sdk/README.md) |

Clients and agents may each speak ACP v2 or v1, on a connection of their own; the daemon
translates between them ([ACP versions](docs/versions.md)); a v1 client that
advertises `ai.localix/terminals` also gets a command's output, and one that advertises
`ai.localix/state` what still runs in a session after its turn (commands, watchers, subagents),
which v1 has no update for. Besides sessions, a client can read
and write the machine's files (a write takes text or any bytes, so a phone can put a file it
picked where an agent reads it), use git (status, diffs, staging a single block, commits,
branches, fetch, pull and push, with the person's own git and identity) and read each agent's plan usage through the daemon's own methods: what
the agent says in its stream or answers from its own program (Claude Code and Codex out of the
box), kept across restarts; the daemon never reads a credential to learn it. It also keeps the
models the person starred, one list for every client of the machine (`_ai.localix/models/favorites`,
`favorite`, and `favorites_changed` to each client at a change), and the person's settings, one
map of keys to JSON values every client reads and sets, a key of one product under its name
(`desktop.theme`) and a shared one plain (`_ai.localix/prefs/get`, `prefs/set`, and
`prefs/changed` to each client at a change), and the projects the person opened, one list of
recent and pinned folders for every client, each a repository's root or a plain folder
(`_ai.localix/projects/list`, `open`, `close`, `pin`, `forget`, and `projects/changed` to each
client at a change), and the person's work, tasks every client of the machine reads and changes,
each in a project with an id of its own, with or without a chat (`_ai.localix/work/list`, `get`,
`create`, `update`, `delete`, `export`, each change once per operation and at a revision, `work/changed` and
`work/deleted` to each client that may read it, and `work/since` for what a client missed while
away), on one board every client shows: each task in a column at a place the daemon gives, with
its note, worker, block, result and last steps, a person, the agent or a named worker making each
change by the board's rules, and each project's limit in `doing` (`work/limit`,
`work/projectChanged`). Using the computer from a turn
(`_ai.localix/computer/*`) is decided here and off by default: it needs `computer.use`, which no
built-in grant allows, and the machine's own component, which is not built in yet; a project a client holds open is kept warm, its files watched and its search
listing ready, so a search there answers at once. The machine's owner can ask the daemon about itself,
restart it in place and read or follow its log (`_ai.localix/daemon/info`, `daemon/restart`,
`daemon/logs`, `daemon/logs/follow`).

The daemon also holds the machine's sign-in to a Localix Account, so no client keeps one of its
own: `localixd login` signs in from a browser here, `localixd login --code` with a code typed on
any device, `localixd account` says as whom, and `localixd logout` signs out. A client does the
same through `_ai.localix/auth/status`, `begin`, `cancel` and `signOut`, and every client hears
`auth/changed`; the address and code of a sign-in under way reach only a device allowed to manage
the account ([account](docs/account.md)).

### A client in TypeScript

`@localix-ai/localixd-sdk` (in [`sdk/`](sdk/README.md)) is the daemon's client for TypeScript,
for an editor extension, a web app behind a relay or a script. Its types, method tables and
decoders are generated from the same two schemas the daemon is held to, ACP v2's and
`ai.localix.schema.json`, so a client keeps no copy of the contract. Every message that arrives
is checked against them before your code sees it:

```ts
import { connect } from '@localix-ai/localixd-sdk'
import { stdioTransport } from '@localix-ai/localixd-sdk/node'

const conn = await connect({
  transport: stdioTransport(), // starts `localixd acp`
  client: { name: 'my-client', version: '1.0.0' },
  handlers: { 'session/request_permission': askThePerson },
})
const { sessions } = await conn.acp.request('session/list')
const machine = await conn.localix?.request('_ai.localix/machine/info')
```

`conn.localix` is `null` when the other side is an ACP agent without the extension. The SDK's
version is the daemon's: `npm install @localix-ai/localixd-sdk` takes the one for the daemon you
run.

## Documentation

| Page                                  | What it holds                                                                                      |
| ------------------------------------- | -------------------------------------------------------------------------------------------------- |
| [Quick start](docs/quickstart.md)     | a client in 25 lines with its stdio transcript, the minimum relay, your own harness                |
| [Running localixd](docs/running.md)   | what `install.sh` checks, `serve`, `acp` and `stop`, the daemon's folder and files, the log, every command |
| [Harnesses](docs/harnesses.md)        | adding agents, every key of `harnesses.toml`, usage `limits`, what the daemon asks of an agent     |
| [Devices and access](docs/devices.md) | which device a connection is, `access.toml`, pairing and revoking devices                          |
| [Localix Account](docs/account.md)    | signing the machine in and out, the two ways, the issuer, what is kept and renewed                 |
| [Trust log](docs/trust.md)            | the account's devices as a log they sign: entries, the relay's part, joining by a code or a key, vectors |
| [Client protocol](docs/protocol.md)   | connecting, sessions, grants, every `_ai.localix/*` method and `ai.localix/*` key, the schema's form |
| [Terminals](docs/terminals.md)       | programs in a terminal of the daemon's: what each source runs and needs, attaching, frames of the screen, typing, what a program says, waiting for it to settle |
| [TypeScript SDK](docs/sdk.md)         | connecting from TypeScript, the transports, what the SDK checks; every option in `sdk/README.md`   |
| [ACP versions](docs/versions.md)      | how v1 and v2 map onto each other, method by method, and what a v1 party loses                     |
| [Link protocol](docs/link.md)         | the relay: admission, the link, the spare, other machines, pairing, Noise, frames, close codes     |
| [Development](docs/development.md)    | the crates and their layers, the checks, conformance, the live check, a release                    |

[`llms.txt`](llms.txt) is the same in one file for an agent. Every JSON and TOML example in
the docs is checked against the official ACP schema of its version, `ai.localix.schema.json` or the
daemon's own configuration reader by `cargo test -p localixd-conformance --test docs`.

## Building from source

The toolchain is the one `rust-toolchain.toml` pins; rustup installs it on the first build.

```sh
cargo build --release -p localixd    # target/release/localixd
cargo run -- <command>               # from the checkout
bun install                          # at the repository root, once: its git hooks run scripts/check --fast
```

## Support

localixd is free and made by a small lab without investors.

## Contributing

Start with [AGENTS.md](AGENTS.md): the layers, the security rules and the checks, each with its id.
`scripts/check` is the one entry point for hand, hooks and CI; [Development](docs/development.md)
says what it runs and how a release is made. Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

The code here is under the MIT License, [LICENSE](LICENSE), and so are the client SDKs. The
executable we release is under the GNU General Public License, version 3 or later
([LICENSE-GPL](LICENSE-GPL)): it links [tinyasr](https://github.com/dkaraush/tinyasr), which hears a
voice and is under that licence. Its source is this folder at the version's tag
(`localixd-v<version>`). A build without it,
`cargo build --release -p localixd --no-default-features`, links none of that code and hears no
voice. The licences of all the code the executable links are in `THIRD_PARTY_NOTICES.txt` and printed
by `localixd licenses`. Made by [Localix Lab](https://localix.ai).
