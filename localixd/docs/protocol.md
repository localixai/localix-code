# The client protocol

localixd is one [Agent Client Protocol](https://agentclientprotocol.com) agent. A client
connects to it as it would to any ACP agent and finds every coding agent the person added behind
it. Below are the ways to connect, how sessions run through the daemon, and every method,
notification and `_meta` key the daemon adds to ACP, each with a JSON example, the grant it needs
and its errors.

The daemon speaks ACP v2 and also v1, one per connection. Its additions are one extension:
methods named `_ai.localix/*` and `_meta` keys named `ai.localix/*`. Three files hold the wire, and
`cargo test -p localixd-conformance --test docs` checks every example on this page against them:

| File                                                     | What it holds                                                                                                   |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `crates/contracts/schema/acp-sdk/schema.unstable.json`   | ACP v2, the draft the daemon speaks (the official SDK's schema)                                                 |
| `crates/contracts/schema/acp-sdk/v1.schema.json`         | stable ACP v1, for a v1 client                                                                                  |
| `crates/contracts/tests/fixtures/ai.localix.schema.json` | the extension: every `_ai.localix/*` method, notification, `ai.localix/*` key and the `data` of its error codes |

The code is the authority. [The last section](#where-the-contract-and-the-daemon-differ) lists
what the contract names that the daemon does not serve yet. How to read
`ai.localix.schema.json` is in [The schema of the extension](#the-schema-of-the-extension). A
TypeScript client can take every type and decoder on this page ready-made from [the SDK](sdk.md).

Related pages: [the link](link.md) for the relay that carries other devices to the daemon,
[harnesses](harnesses.md) for the agents behind it, [quick start](quickstart.md) for the short
paths.

## Connecting

Every connection carries JSON-RPC 2.0, one message at a time, and names a device. What the
connection may do is that device's grant in `access.toml` (see [Devices and
grants](#devices-and-grants)). A message from a client is at most 32 MiB; a longer one ends the
connection.

| Way in                  | Framing                                        | Device                            |
| ----------------------- | ---------------------------------------------- | --------------------------------- |
| `localixd acp` on stdio | one JSON message a line                        | `local`                           |
| the Unix socket         | WebSocket at `/acp`, one text frame each       | `local`                           |
| the TCP port            | WebSocket at `/acp`, one text frame each       | the device of the token or ticket |
| a stream of the link    | one sealed binary frame each ([link](link.md)) | `web-<8 hex>`, the browser's key  |

### stdio

`localixd acp` speaks ACP on stdin and stdout, newline-delimited. It passes its stdio to the
folder's `localixd serve` byte for byte, starting one in the background when none runs, so every
client shares the same sessions and agent processes. When none can be reached, it serves on its
own until stdin closes (`--embedded` always does). Its exit code tells the client whether the
daemon handed over (0) or failed ([running.md](running.md#running-it)). Any ACP client that starts an agent as a command can start this one:
the command `localixd`, the arguments `["acp"]`.

### The Unix socket

`serve` listens on `daemon.sock` in its folder (`~/.localixd/daemon.sock`, or under
`LOCALIXD_HOME`), mode 0600. A client opens a WebSocket on it at the path `/acp` and sends one
text frame per message. Whoever can open the socket is the person at the machine, the device
`local`. A request to another path is answered 404; a request to `/acp` that is no upgrade, 426.

### A browser on this machine

A browser's extension needs no port and no token: the browser starts `localixd` itself through
its native messaging. `localixd browsers` (which `install.sh` runs) writes the host file
`ai.localix.localixd.json` into `NativeMessagingHosts` under each Chromium browser's folder that
exists for this user, naming the program (`~/.local/bin/localixd`, which follows every update) and
the extensions that may start it: Localix Code for Chrome, from the store and built from its
repository (`crates/localixd/data/extensions.json`), those `--extension <id>[,<id>…]` names, and those the
file let in before, so an application's installer adds its own and takes nobody else's away.
Which one connects changes nothing the daemon does; `--remove` takes the files away. The browser starts
`localixd chrome-extension://<id>/`, which reaches the `serve` of its folder as `localixd acp`
does, starting one when none runs.

It is not `local` but the narrower device `browser`, which any client of the socket may ask to be
(`ws://localhost/acp?device=browser`; any other device asked for there is refused `403`). What a
page shows an agent is written by whoever made the page, so while `access.toml` does not list
`browser` its grant keeps it to its chats' folder, `~/.localix/chrome` (made by the host when
missing): it may start, read, prompt, approve, configure and delete the sessions there, and read
and write their files, `files/mkdir` making a folder for each new chat; it may not browse the
machine, change git, open a shell, sign an agent in, name a local MCP server, update the daemon or
manage devices. A person lets it do more by listing `[devices.browser]` in `access.toml`, as any
device. It connects while `local` would.

Each message, either way, is a 32-bit length in the machine's byte order and that much JSON. The
first toward the browser is
`{"hello": {"home": "/Users/me", "chats": "/Users/me/.localix/chrome", "version": "0.7.0"}}`: the
person's home, the chats' folder by its real path, and the daemon's version. Every message
after it, either way, is a piece of an ACP line, `{"text": "…", "more": true}` and the last with
`"more": false`: a browser takes at most 1 MiB in one message from its host, so a piece holds at
most 128 KiB of the line, cut on a character's edge. A line past 32 MiB, or a message that is no
piece, ends the connection.

### The TCP port

`serve --listen` or `daemon.toml` may open a TCP port as well (flags over the file,
[running.md](running.md#where-serve-listens)). On a loopback address a token never leaves the
machine:

```toml daemon
[listen]
socket = true
tcp = "127.0.0.1:7787"
allowed_origins = ["http://localhost:5173"]
```

A port other machines reach (`0.0.0.0`, `[::]`, a LAN address) is listened on only with an allow
list and `insecure`: a connection from an address the list does not name (this machine always
may) is closed before its request is read, and a token crosses the network in the clear, in plain
`ws://`. A login by the daemon's password that also encrypts the connection is coming.

A program opens `ws://127.0.0.1:7787/acp` with `Authorization: Bearer <token>`. The token is
one `localixd devices add <name> --token` printed (shown once; that device's grant applies), or
the owner's, the `token` file in the daemon's folder (the device `local`).

A page in a browser cannot set that header on a WebSocket, so it trades the token for a ticket
first: `POST /ticket` with the same `Authorization` header answers

```json link ticket
{ "ticket": "q9CwZ0mF4rT1yKp7s2LxN8vB3hJ6dGaE5uWcXoYiQe0", "expires_in": 30 }
```

and the page opens `ws://127.0.0.1:7787/acp?ticket=<ticket>` within 30 seconds. A ticket opens
one connection. A request with an `Origin` header is let in only from the port's own page
(`http://127.0.0.1:<port>`, `http://localhost:<port>`, `http://[::1]:<port>`) or one listed in
`allowed_origins`; one without `Origin` is a program's. Refusals are plain HTTP: 401 for no token,
an unknown one or a used ticket, 403 for an origin not allowed or a device that may not connect.

### A stream of the link

A browser, a phone or another machine of the same Localix Account reaches the daemon through the
relay while the machine is signed in. The relay carries binary frames it cannot read; each ACP
message is one sealed frame. Everything on this page holds on such a stream; [link.md](link.md)
has the admission, the framing and the handshakes.

## Initialize and the version

The first request is `initialize`. A v2 client asks for 2 and names the extension in its
capabilities:

```jsonl acp-v2
{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":2,"info":{"name":"my-client","version":"1.0.0"},"capabilities":{"_meta":{"ai.localix/protocol":5}}}}
{"jsonrpc":"2.0","id":0,"result":{"protocolVersion":2,"info":{"name":"localixd","title":"Localix","version":"0.1.0"},"capabilities":{"_meta":{"ai.localix/protocol":5},"session":{"delete":{},"mcp":{"acp":{},"http":{},"stdio":{}},"options":{},"prompt":{"embeddedContext":{},"image":{}}}},"authMethods":[],"_meta":{"ai.localix/daemon":{"version":"0.1.0","protocol":5,"harnesses":[{"id":"claude-acp","name":"Claude Code","source":"installed","state":"ready"},{"id":"codex-acp","name":"Codex","source":"installed","state":"ready"},{"id":"my-agent","name":"My agent","source":"config","state":"ready"}],"access":{"device":"local","name":"This machine","decisions":{"sessions.read":"allow","sessions.prompt":"allow","sessions.approve":"allow","sessions.cancel":"allow","sessions.start":"allow","sessions.configure":"allow","sessions.delete":"allow","fs.browse":"allow","files.read":"allow","files.write":"allow","git.write":"allow","usage.read":"allow","agents.login":"allow","mcp.local":"allow","terminals.shell":"allow","daemon.update":"allow","devices.manage":"allow","account.manage":"allow"}},"browser":true}}}}
```

The version follows ACP v2's rule: the highest the daemon speaks at or below the one asked. A
client that asks 1 is answered 1 and spoken to through a translator ([versions.md](versions.md)
has what v1 cannot carry). One that asks 2 or more is answered 2. One that asks 0 is refused:

```jsonl acp-v2
{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":0,"info":{"name":"old-client","version":"0.1.0"}}}
{"jsonrpc":"2.0","id":0,"error":{"code":-32022,"message":"Unsupported protocol version","data":{"requested":0,"supported":[1,2]}}}
```

A version that is no number is `-32602`. A v1 client says the same things in v1's names, the
extension under `clientCapabilities._meta`:

```json acp-v1
{
  "jsonrpc": "2.0",
  "id": 0,
  "method": "initialize",
  "params": {
    "protocolVersion": 1,
    "clientInfo": { "name": "my-v1-client", "version": "1.0.0" },
    "clientCapabilities": {
      "fs": { "readTextFile": false, "writeTextFile": false },
      "terminal": false,
      "_meta": { "ai.localix/protocol": 5 }
    }
  }
}
```

A v1 client that shows a command's output adds `"ai.localix/terminals": {}` to the same `_meta`.
v1 has no update kind for a display terminal, so without it a tool call's `terminal` item and
its `terminal_update` and `terminal_output_chunk` are left out; with it, the item stays and each
of those updates comes as `_ai.localix/session/terminal` ([Notifications of the
extension](#notifications-of-the-extension), [versions.md](versions.md)). A v2 client has them as ACP's own updates and needs no marker.

A v1 client that shows what still runs in a session after its turn (a command left in the
background, a watcher, a subagent) adds `"ai.localix/state": {}` there too. v1 has no
`state_update`, so without it the client hears only its prompt answered; with it, each
`state_update` of the session, and of a subagent's own session the client is passed
(`subagents`), also comes as `_ai.localix/session/state`. The prompt is answered at `idle` either
way.

The daemon offers no file system and no terminal to an agent, whatever the client says it has.
It offers every harness forms and links (`elicitation.form`, `elicitation.url`), and puts them
only to clients whose own `capabilities.elicitation` names that mode ([Forms and
links](#forms-and-links)). It also says it runs terminal sign-ins (`auth.terminal`; to a v1
harness, v1's `clientCapabilities.auth.terminal` beside it), so a harness lists the sign-in
methods a client carries out by running its program. `authMethods` is empty: the daemon itself
asks no sign-in. A harness's
sign-in passes through it: its methods are in its detail, and a client calls ACP's sign-in methods
naming the harness ([Signing a harness in](#signing-a-harness-in)).

### The extension

`ai.localix/protocol` in the capabilities' `_meta` advertises the extension; its value is the
contract's protocol number, 7 today. The daemon puts it in every `initialize` answer
(`agentCapabilities._meta` for a v1 client), and in `ai.localix/daemon`'s `protocol`: the number
the connection speaks. That is the client's own number while the daemon still serves it (from the
oldest it keeps, 5 today, to its own), so a newer daemon answers an older client in its terms;
the SDK works with a daemon of its own number alone (`OLDEST_DAEMON_PROTOCOL`, 7 today), since
its clients send every prompt through the daemon's queue (`_ai.localix/queue/*`) and keep none of
their own, so a client meeting an older daemon asks for its update rather than half-working;
otherwise it is the daemon's number, and the client knows which side is behind: a number below
its own is an older daemon, which the client updates to its own version (the SDK's version is the
daemon's), and a number above it a daemon that has dropped it. A new method, a new optional field
and a new value of an enum a client receives (every one is open) raise no number; a change a
client must follow raises it, the daemon keeps serving the clients of the release before, and the
daemon's version rises with any change to the contract (`scripts/version-check`). A client that puts it in its own request is sent the
extension's notifications (`_ai.localix/sessions/changed`, `sessions/pending`, `harnesses/changed`,
`harnesses/preparing`, `usage/changed`, `models/favorites_changed`, `prefs/changed`, `projects/changed`, `work/changed`, `work/deleted`, `work/projectChanged`, `files/changed`, `session/gap`, `queue/changed`, `voice/changed`, `voice/heard`, `voice/ended`, `voice/spoke`, `voice/spoken`, `access/changed`) and, if its device may manage
devices, the `_ai.localix/access/ask` requests. A client without it gets plain ACP only;
`_ai.localix/session/terminal` and `_ai.localix/session/state` go by their own markers,
`ai.localix/terminals` and `ai.localix/state`, to a v1 client. Any client
may call the `_ai.localix/*` methods and is answered the same way, and the `ai.localix/*` keys
inside standard messages reach everyone, since ACP lets a peer ignore keys it does not know. The key
and its shape are in `crates/contracts/src/meta.rs` and `ai.localix.schema.json`.

The number is raised by any change a client must follow. A client built for another number than
the answer carries may misread the daemon, and should tell the person so.

A new value is not such a change. Since protocol 5, as in ACP itself, every string enum and tagged
union a client receives is open: a client must take a value it does not know (a harness state, a
capability, a kind) and handle it as the field says in `ai.localix.schema.json`, usually by showing
it as it came. What a client sends stays strict: a value the daemon does not know in a request's
params is refused with `-32602`, and the reason names the field.

```json localix ai.localix/protocol
5
```

`ai.localix/daemon` on the answer's own `_meta` (not in the capabilities: it is data about the
daemon, not an advertisement) is what the daemon says of itself and of this connection: its version,
the protocol number, every harness as a name and an icon to show, the device's whole grant, and
`browser: true` when it offers the machine's browser ([`_ai.localix/browser/serve` and
`browser/call`](#_ailocalixbrowserserve-and-browsercall); absent from a daemon before it),
`mcpServe: true` when it takes [`_ai.localix/mcp/serve`](#_ailocalixmcpserve) and, from the same
version on, the program a session is at work in ([`_ai.localix/session/app`](#_ailocalixsessionapp)),
and `machine`: this machine's device id (32 hex characters, the first 16 bytes of SHA-256 of its
device key, as `_ai.localix/machines/list` gives other machines), the same to a client on the
machine and to one through the relay and kept across restarts, absent while the machine has no
device key. A project is named across the person's machines by `(machine, projectId)` and a task
by `(machine, projectId, workId)`. A client hides what the grant denies.

```json localix ai.localix/daemon
{
  "version": "0.1.0",
  "protocol": 5,
  "harnesses": [
    { "id": "claude-acp", "name": "Claude Code", "source": "installed", "state": "ready" }
  ],
  "access": {
    "device": "web-3fa2c9d1",
    "name": "Phone",
    "decisions": {
      "sessions.read": "allow",
      "sessions.prompt": "allow",
      "sessions.approve": "allow",
      "sessions.cancel": "allow",
      "sessions.start": "allow",
      "sessions.configure": "deny",
      "sessions.delete": "deny",
      "fs.browse": "deny",
      "files.read": "allow",
      "files.write": "deny",
      "git.write": "deny",
      "usage.read": "allow",
      "agents.login": "deny",
      "mcp.local": "deny",
      "terminals.shell": "deny",
      "computer.use": "deny",
      "computer.locked": "deny",
      "daemon.update": "deny",
      "devices.manage": "deny",
      "account.manage": "deny"
    },
    "folders": ["/home/ana/shop"]
  },
  "browser": true,
  "mcpServe": true
}
```

`folders` and `harnesses` are absent when the grant covers every one.

`ai.localix/outdated` is on the answer's `_meta` only when `localixd acp` carried it from a
`serve` older than itself that it kept rather than replaced: one that holds a turn or a terminal,
cannot say whether it does, or could not be ended ([Running](running.md#running-it)). It names
the `serve`'s version (`serveVersion`, absent when it said none), the `acp`'s (`acpVersion`) and
whether the `serve` was idle (`yes`, `no` or `unknown`; a value a client does not know reads as
`unknown`). A client says that an older daemon holds the folder and offers the person a restart:
`localixd stop`, then `acp` again.

```json localix ai.localix/outdated
{ "serveVersion": "0.7.0", "acpVersion": "0.9.0", "idle": "no" }
```

## Sessions

A session lives in one harness, the agent that runs it. The daemon gives each session its own id
(a UUID) and keeps which harness session it stands for; the conversation stays with the agent.

### Starting one

`session/new` takes the folder (an absolute path to a folder that exists) and the MCP servers to
give the agent. The session starts in the default harness (`default` in `harnesses.toml`), or in
the one `_meta` `ai.localix/harness` names:

```jsonl acp-v2
{"jsonrpc":"2.0","id":1,"method":"session/new","params":{"cwd":"/home/ana/shop","mcpServers":[],"_meta":{"ai.localix/harness":{"id":"claude-acp"}}}}
{"jsonrpc":"2.0","id":1,"result":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","configOptions":[{"type":"select","configId":"model","category":"model","name":"Model","currentValue":"claude-acp/fast","options":[{"groupId":"claude-acp","name":"Claude Code","options":[{"name":"Fast","value":"claude-acp/fast"},{"name":"Smart","value":"claude-acp/smart","description":"Slower, better"}],"_meta":{"ai.localix/harness":{"id":"claude-acp","name":"Claude Code"}}},{"groupId":"codex-acp","name":"Codex","options":[{"name":"Default","value":"codex-acp/default"}],"_meta":{"ai.localix/harness":{"id":"codex-acp","name":"Codex"}}}]},{"type":"select","configId":"mode","category":"mode","name":"Mode","currentValue":"ask","options":[{"name":"Ask","value":"ask"},{"name":"Code","value":"code"}]}],"_meta":{"ai.localix/harness":{"id":"claude-acp","name":"Claude Code"}}}}
```

The answer's `_meta` says which harness the session runs in. The model values here are an
agent's own model ids under its harness id; a client treats them as opaque.

A session made enters the list at its first turn, not at `session/new`: an agent keeps nothing of
a session never prompted, so one made and left (a chat tab opened and closed) would fill a
person's history with empty chats. Until its first turn begins the session is not in
`session/list`, not told in `_ai.localix/sessions/changed` and not given by
`_ai.localix/sessions/since`; the client that made it uses it as any other (load, prompt, options).
When the turn begins, every client that may list it hears `created`, with that moment. A session
made and deleted or closed with no turn is never told; a daemon started again lists only what the
agents list.

`configOptions` in `session/new` (ACP's initial values, offered as `session.options`) are set in
list order once the harness has made the session, before the answer, whose options are the values
the session then has. The model select's value is set as the harness's own model; an entry the
session does not have, of the wrong `type`, of a value it does not offer, of another harness's
model, or one the harness refuses, is ignored, as ACP asks.

`session/options` answers what a session would start with, and makes none: the model select (its
harness `_meta` `ai.localix/harness`, else the default) and that harness's other options, as the
daemon last learned them from it, and `availableCommands`, the slash commands that harness last
offered in that folder, else in any folder, once it has offered some. Commands are learned from
every `available_commands_update` of the harness's sessions and from the `availableCommands` of
its `session/new`, load and resume answers, per folder (a project adds commands of its own, up to
32 folders per harness, the least recently seen dropped), and kept with its options across
restarts. A harness that itself offers `session.options` and has run since the daemon started is
asked for the folder, and its answer is what is answered and learned, its commands with it. With
a `sessionId`, it is what opening that session gives: a live session's own, else its harness's as
learned in its folder; `-32002` for one the daemon does not know. It needs `sessions.start` for
that folder and harness and, with a `sessionId`, `sessions.read` on that session.

What the daemon learned of a harness does not wait for a session of it: after each check of the
harnesses it asks, once per version and build, and again as a person looks at it, each harness in an empty folder of its own (never the
person's home): `session/options` where the
harness offers it, else a trial `session/new` it never lists
([harnesses.md](harnesses.md#what-each-agent-offers-learned-before-any-session)). So the model
select lists every agent's models from the first chat, and a session with no turn yet is sent a
`config_option_update` with its select again as each harness is learned. A session of a harness
whose models are others since is sent its select too while a client watches it: the harness's models
of now, then any the session alone lists.

For a new session, a harness with no process is started once the answer is sent, so the
`session/new` that follows finds it running; the answer never waits for that start, and a start
that fails does not change it. A harness that runs keeps running ten idle minutes from that
`session/options` ([running.md](running.md#running-it)). A client asks it as it shows a new chat's
composer.

The harness is also asked for a spare: a `session/new` in that folder with no MCP servers, made
ahead and kept aside (never listed, its updates dropped). A client's `session/new` of that harness
in that folder with no MCP servers takes it at once, with no wait on the agent, and the next spare
is asked for. Each harness keeps one spare, in the folder last shown; showing a new chat in another
folder closes the old one. None is made in the person's home, which holds no project: an agent
there would look through all of it before the person asked for anything. A spare keeps its harness running: the idle stop waits for none. With
`[harnesses] learn = false` no spare is made.

```jsonl acp-v2
{"jsonrpc":"2.0","id":9,"method":"session/options","params":{"cwd":"/home/ana/shop","_meta":{"ai.localix/harness":{"id":"codex-acp"}}}}
{"jsonrpc":"2.0","id":9,"result":{"configOptions":[{"type":"select","configId":"model","category":"model","name":"Model","currentValue":"codex-acp/default","options":[{"groupId":"codex-acp","name":"Codex","options":[{"name":"Default","value":"codex-acp/default"}],"_meta":{"ai.localix/harness":{"id":"codex-acp","name":"Codex"}}}]}]}}
```

It needs `sessions.start` for that folder and harness, and `mcp.local` to name a stdio MCP server
or one at a loopback or private address. It is refused with:

| Code     | When                                                                                                                                                                                                            |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-32003` | the device may not start a session there (`data`: the capability and why)                                                                                                                                       |
| `-32602` | the folder is relative, missing or the daemon's own; `no such harness` (`data.harness`); the harness needs a command that is not installed (`data.missing`); it speaks neither ACP v1 nor v2 (`data.supported`) |
| `-32603` | the harness did not start, or the daemon is stopping (`data.harness`)                                                                                                                                           |

### MCP servers a client serves (`acp`)

A client may serve an MCP server itself, a browser's tools say, and give it to a session as an
`acp` server: `initialize` offers `session.mcp.acp`, and `session/new` and `session/resume` take
one in `mcpServers` beside the others. The daemon starts and dials nothing for it, so it needs no
`mcp.local`; the rest of the list still needs what it needs.

```json acp-v2 McpServerAcp
{ "type": "acp", "name": "browser", "serverId": "srv-1" }
```

A harness is given it as an `http` server of the daemon's MCP bridge, one loopback port per run of
the daemon, at an address that holds a secret of 256 bits drawn at the start, the chat and the
server's name (percent-encoded):
`http://127.0.0.1:<port>/mcp/<secret>/<chat>/<name>`, with no headers. The chat is the session's
id; a session being made has no id until its harness answers, and its harness may call before
that, so `session/new` names it `new-` and 16 hex digits drawn for it, which stands for the session
from then on. A chat with an `acp` server takes no spare: a spare's harness would call before any
client said it serves the server. A daemon that could not take a port offers no `acp` and leaves
such servers out of what a harness is given. So does a harness that did not advertise `http` MCP
servers in its `initialize` answer (`session.mcp.http`, v1's `mcpCapabilities.http`), as ACP has a
client give `http` ones only to an agent that did: its chat starts without the client's servers,
the rest of the list given as it came, and the daemon logs `mcp.not_given` at `debug`.

A client on this machine (the device `local`) may serve a server to every chat here, those another
device started and named one of the same name in too, by `"ai.localix/everyChat": true` in the
server's `_meta`: an application's window on the desk, where a chat begun on a phone finds its
tools. From then until it closes it is asked for such a chat's calls under the id `<name>/<chat>`,
before a client elsewhere that declared the server and after one on this machine that declared it
in that very chat. From any other device the key says nothing. An application with no chat open says the same with
[`_ai.localix/mcp/serve`](#_ailocalixmcpserve). A client that names the server with
`false` there serves it to nobody, that chat no more if it did before: its chat is given the server, and
the application's window that serves every chat is asked for it, as for a small window of the same
application.

```json acp-v2 McpServerAcp
{ "name": "window", "serverId": "window/draft-1", "_meta": { "ai.localix/everyChat": true } }
```

A request the harness posts there goes as `mcp/message` to the one connection that last declared
the server for that session (by `session/new` or `session/resume`), never to the other watchers;
a later declaration takes over, and a connection's close forgets its own. A connection serves a
session only while its device may read it and start one there (`sessions.read`, `sessions.start`):
one whose grant narrows since is asked nothing more, and a call it was asked and has not answered
is taken back from it (`$/cancel_request`) and answered as for a server no connection serves.
Declaring is serving: a `session/resume` that names no `acp` server is a read (a client taking the
chat's transcript for another chat) and takes over nothing, and when the harness opens the session
again for it, the harness is given the chat's `acp` servers as they were last given, so a read
never takes a chat's tools from it or from the client that serves them:

```json acp-v2 MessageMcpRequest
{ "serverId": "srv-1", "requestId": "localixd-7", "method": "tools/list", "params": {} }
```

The client answers with the MCP result or the MCP error, which the harness reads as the response
to its request, under its own id; an ACP error is read as an MCP error of the same code and
message. The notifications and responses the harness posts are taken and not passed on, and so
are a client's own `mcp/message` notifications: the bridge keeps no stream back to a harness.

```json acp-v2 MessageMcpResponse
{ "result": { "tools": [{ "name": "snapshot", "inputSchema": { "type": "object" } }] } }
```

When no open connection serves the server (the chat's browser panel was closed, or its device may
serve the chat no more), the bridge answers itself so the agent's turn goes on: `tools/call` with a result whose `isError` is true and
whose text says which application is not open, by what the client that last served the server
called itself in `initialize` (`info`: its `title`, else its `name`; one line, at most 64
characters); `tools/list` and `initialize` with the last result a client gave for that server
(kept for 64 servers, 1 MiB each), else an error; `ping` with `{}`; anything else with an error. A client that does not answer within 120 seconds is sent
`$/cancel_request` for it, and the harness reads an error (`-32603`); at most 256 calls wait for
clients at once.

The bridge is HTTP as MCP's streamable transport needs it and no more: a POST of one JSON-RPC
message, a request answered `200` with JSON and a notification or a response `202` with no body;
GET and DELETE `405` (no stream, no MCP session); an address it did not give `404`; a body with no
`content-length` `411` and one over 4 MiB `413`; a `host` other than `127.0.0.1`, `localhost` or
`[::1]`, or any `origin` (a page in a browser), `403`. It serves 64 connections at once.

The browser a chat's client serves belongs to that chat. The machine's browser, which any program
of the person's may drive with no chat, is served and called through the same relay
([`_ai.localix/browser/serve` and `browser/call`](#_ailocalixbrowserserve-and-browsercall)).

### System sessions

An application may have a question of its own for an agent: a text to put right, a commit's message, a
chat's title. That is no chat of the person's, and it asks for it by `_meta` `ai.localix/kind`:

```jsonl acp-v2
{"jsonrpc":"2.0","id":1,"method":"session/new","params":{"cwd":"/home/ana/.cache/app/aside","mcpServers":[],"_meta":{"ai.localix/harness":{"id":"claude-acp"},"ai.localix/kind":"system"}}}
{"jsonrpc":"2.0","id":1,"result":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","configOptions":[],"_meta":{"ai.localix/harness":{"id":"claude-acp","name":"Claude Code"},"ai.localix/kind":"system"}}}
```

An application that goes on with its dialog the next time it runs asks for an `aside` instead. Either is
used as any session is, and differs in whose it is:

| | `chat` (a session of no kind is one) | `system` | `aside` |
| --- | --- | --- | --- |
| `session/list`, `_ai.localix/sessions/changed`, `sessions/since` | from its first turn | never, to nobody | never, to nobody, its deletion neither |
| Another connection that names it | as its grant says | `-32002`, there is no such session | of this machine (`local`), as its grant says; of any other device, `-32002`, and its `session/cancel` does nothing |
| An agent's question | to every watcher that may answer | to the connection that made it | to every watcher |
| Its client closes it, or is gone | the turn goes on, or is cancelled as [Close and delete](#close-and-delete) says | the turn is cancelled and the session deleted | with the last client that watches it the turn is cancelled, a prompt that waits is not sent, and the session stays |
| Its client is gone, or may start none any more, before `session/new` is answered | closed in its harness, in no list | deleted | deleted |
| The daemon ends | it is there again | what is left of it is deleted as its harness is next ready | it is there again |
| The spare for the next new chat | taken, and the next one asked for | left alone | left alone |
| Who may start one | a device with `sessions.start` | the same, on this machine's own socket (`local`); any other is refused `-32003`, `not-granted` | as `system` |
| How many there may be | any number | any number | 1000: past it `session/new` is `-32602` with the reason |

An `aside` belongs to no connection. Any client of this machine that knows its id opens it with
`session/resume` (whose answer says `"ai.localix/kind":"aside"`), after its application or the daemon was
closed, and the agent has it open again with all that was said. `session/delete` ends it: until then the
agent keeps it, so the application that made it is the one to delete it. It is no task's chat, whoever
gives it (`_ai.localix/work/create`, `update`: `-32602`), since every device that reads the task would be
told its id.

Nobody sees a system session but the client that made it, nor an `aside` but the programs of this machine
that know its id, so the application answers for either: one that gives the agent text from elsewhere puts
the session in a mode that does nothing unasked, and refuses what the agent asks. It asks for that mode
before each prompt of a dialog: an agent whose process was started again since is in the mode it starts in,
and the watchers are told so (`config_option_update`) before the prompt goes to it. The SDK's `ask` does all
of it for one question ([sdk.md](sdk.md#one-question)), and the Rust SDK's `Talk` for a dialog. The daemon's
log names the application and the harness (`session.system`, `session.aside`) and how long a system session
lasted (`session.system_ended`), never what was said.

A daemon from before kinds makes a chat of it and answers no `ai.localix/kind`: a client that finds
none deletes the session instead of asking in it. A kind the daemon does not know is `-32602`.

### Whose a session is

One daemon serves many products: an editor, a trading window, a script. Each says its own key once, in
its `initialize`, and what it makes is kept under it:

```jsonl acp-v2
{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":2,"info":{"name":"shop-watch-app","version":"1.0.0"},"capabilities":{"_meta":{"ai.localix/protocol":7,"ai.localix/product":{"key":"shop-watch"}}}}}
```

| The client says | `session/list`, `_ai.localix/sessions/changed` and `sessions/since` hold |
| --- | --- |
| a `key` | the sessions made under that key |
| a `key` and `"unclaimed": true` | those, and the sessions of no product: made before products had keys, or by a client that says none |
| nothing | every session |

- The key is the product's own word: 1 to 64 of `a-z`, `0-9`, `_` and `-`, from a letter or a digit. The
  daemon keeps it and compares it, and knows none. Anything else under the key is refused, `-32602`.
- A product is not a client. Its app, its page and its editor extension say one key and share their
  sessions, each naming itself in `info`.
- A session is its maker's for good: opened by another product, moved to another harness, or found again
  after the daemon was started anew, it stays whose it was. Each list entry says it, in `_meta`
  `ai.localix/product`.
- It is what a list shows, and no right. A session is opened by its id as the device's grant allows,
  whoever made it; what a device may reach its grant alone says ([Devices and grants](#devices-and-grants)).
- It is apart from what a session is for (`ai.localix/kind`): an application's own question or dialog is in
  no list, its product's neither.

A daemon from before products pays no heed to the key and lists every session.

### The model select, and moving a session

The model select (`configId` `model`) groups the models by harness, each value
`<harness>/<model>`, or the harness id alone for one that offers no models. Each group's `_meta`
names its harness. Until the session's first turn the select offers every harness that can run
here and that the device may start a session on (`sessions.start` there, S1), however often and
by however many daemons the session is opened. Choosing a value of another harness moves the
session: the daemon opens a session in that harness with the same folder and MCP servers, sets
the model there, ends the one it left, keeps the session's id and answers with the new options.
A client that knows nothing of harnesses picks one by its model.

A harness that groups its own models (by the provider that serves each) has them flattened into
its group: each model's name keeps its own group's name in front (`OpenAI · GPT-6.2`), and its
`_meta` says the group and the model's own name under `ai.localix/provider`, so a client can group
them again.

```jsonl acp-v2
{"jsonrpc":"2.0","id":2,"method":"session/set_config_option","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","configId":"model","type":"id","value":"codex-acp/default"}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","update":{"sessionUpdate":"available_commands_update","availableCommands":[]}}}
{"jsonrpc":"2.0","id":2,"result":{"configOptions":[{"type":"select","configId":"model","category":"model","name":"Model","currentValue":"codex-acp/default","options":[{"groupId":"codex-acp","name":"Codex","options":[{"name":"Default","value":"codex-acp/default"}],"_meta":{"ai.localix/harness":{"id":"codex-acp","name":"Codex"}}},{"groupId":"claude-acp","name":"Claude Code","options":[{"name":"Fast","value":"claude-acp/fast"},{"name":"Smart","value":"claude-acp/smart"}],"_meta":{"ai.localix/harness":{"id":"claude-acp","name":"Claude Code"}}}]}]}}
```

From its first turn (a prompt the harness took, or a turn the harness says it runs), and for a
session its harness listed, the select offers its own harness alone; the daemon says so with a
`config_option_update`. A value a select does not offer now, the daemon's or a harness's own (a
mode, say), is `-32602`, with the values it does offer in the error's `data.values` (ACP's session
config options: the values offered are the values taken):

```jsonl acp-v2
{"jsonrpc":"2.0","id":7,"method":"session/set_config_option","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","configId":"model","type":"id","value":"claude-acp/fast"}}
{"jsonrpc":"2.0","id":7,"error":{"code":-32602,"message":"Invalid params","data":{"reason":"not a model this session can take; start a new one for another harness","value":"claude-acp/fast","values":["codex-acp/default"]}}}
```

A harness that cannot open the session or refuses the model answers with its own reason; its new
session is ended and nothing else changes, as a refused set must. Setting any option needs
`sessions.configure`. A boolean option is set with `"type": "boolean"`.

#### What a person chose stays

A harness keeps a session's history, not its options: when it opens the session again, after its
process ended or the daemon was started anew, the session has the harness's own defaults. So the daemon
remembers each option a client set (`session/set_config_option`, or `configOptions` in `session/new`)
once the harness took it, and sets it again whenever the harness opens the session. It keeps
the choices with the session, for each harness it was in, and deletes them with it.

- They are set before anything else is asked of the session, so no prompt runs under an option the
  person did not choose, and the clients are told the options once, as they are in the end. A session
  opened from memory shows the choices from the first answer.
- Another model often puts the other options at its own defaults: those the person chose are set
  again where the new model offers the value. A value it does not offer stays remembered, and is
  set once a model that offers it is chosen.
- When the harness changes an option itself while it has the session open (an agent that leaves its
  plan mode, say), the choice of that option is what it is now. An option nobody set is never
  remembered: it is as the harness has it.
- A value the harness refuses is forgotten, with a line in the log (`session.choice_refused`), and
  what was asked goes on. One it did not answer in time is tried at the next opening.
- A session made before the daemon kept choices has nothing recorded, which is not the same as nothing
  chosen. For its option of the category `thought_level`, and for that one alone, the daemon takes the
  value the person chose last in that harness: the one recorded in the session they wrote in last among
  those that have one. The clients are shown it before the harness opens the session, it is set as a
  choice is, and from then it is that session's own. With no such value the option is as the harness
  has it, as it stays in a session made since in which nobody chose one.

This holds for a mode under which the agent acts without asking (`ai.localix/approvals`: `false`)
as for any other. Once a person set it in a session, it is set again there with no client connected
(a prompt that waited in the queue goes by itself), until a person or the harness changes it. No
other session gets it, one with nothing recorded among them, and the daemon never chooses one itself.

### A prompt and its turn

`session/prompt` is answered as soon as the harness has taken the prompt, with the `messageId`
of the person's message. The turn then lives in `session/update`s: a `state_update` of
`running`, what the agent says and does, and a `state_update` of `idle` with the stop reason.
Every watcher of the session gets the same updates.

```jsonl acp-v2
{"jsonrpc":"2.0","id":3,"method":"session/prompt","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","prompt":[{"type":"text","text":"list the files"}],"idempotencyKey":"5d0e9a43-1c7b-4f6e-8a21-9b3c2d4e5f60"}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","update":{"sessionUpdate":"user_message","messageId":"lxd1-u1","content":[{"type":"text","text":"list the files"}],"_meta":{"ai.localix/place":{"turn":"2"},"ai.localix/prompt":{"idempotencyKey":"5d0e9a43-1c7b-4f6e-8a21-9b3c2d4e5f60"}}},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:6","ai.localix/at":1795953600000}}}
{"jsonrpc":"2.0","id":3,"result":{"messageId":"lxd1-u1"}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","update":{"sessionUpdate":"state_update","state":"running","_meta":{"ai.localix/place":{"turn":"2"}}},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:7","ai.localix/at":1795953600012}}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","update":{"sessionUpdate":"agent_message_chunk","messageId":"lxd1-m2","content":{"type":"text","text":"Here they are."},"_meta":{"ai.localix/place":{"turn":"2","answer":"3"}}},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:8","ai.localix/at":1795953601200}}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","update":{"sessionUpdate":"state_update","state":"idle","stopReason":"end_turn","_meta":{"ai.localix/place":{"turn":"2"}}},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:9","ai.localix/at":1795953602400}}}
```

A prompt sent again with an `idempotencyKey` already taken in the session is not put to the
harness again: it is answered as the first was, with the same `messageId`. A prompt sent with no
key gets one of the daemon's own. Either way the person's message, as the harness reports it,
carries the key under `ai.localix/prompt`, so a client can match the echo to what it sent. A
prompt sent while a turn runs goes to the harness at once, which joins it to that turn or answers it
after; one that is to wait for the turn's end is put in the session's queue instead
([`_ai.localix/queue/*`](#_ailocalixqueueput-queueget-queueremove-queuenow-queueresume)). A
prompt needs `sessions.prompt`. The `_meta` keys on each update are described
[below](#meta-keys).

### Permissions

When an agent asks permission (`session/request_permission`), the daemon puts the question to
every client watching the session whose device may answer it (`sessions.approve` not denied).
The first answer wins; the daemon withdraws the question from the others with `$/cancel_request`.
A question asked while nobody watches waits and goes to whoever opens the session next. A
question a subagent asks in its own session, a form or a link too, goes the same way to the
watchers of the session that started it, under the subagent's `sessionId`, and the parent's turn
waits on it. Its `_meta` names that session (`ai.localix/chat`), so a client that opened the chat
after the subagent was announced knows where it belongs.

```jsonl acp-v2
{"jsonrpc":"2.0","id":41,"method":"session/request_permission","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","title":"Run ls","subject":{"type":"tool_call","toolCall":{"toolCallId":"call-1","title":"Run ls","kind":"execute","status":"pending"}},"options":[{"optionId":"allow","name":"Allow","kind":"allow_once"},{"optionId":"always","name":"Always allow","kind":"allow_always"},{"optionId":"deny","name":"Deny","kind":"reject_once"}]}}
{"jsonrpc":"2.0","id":41,"result":{"outcome":{"outcome":"selected","optionId":"allow"}}}
```

A cancelled turn answers each of its open questions `cancelled`. While a question is open, the
session's list entry reads `waiting` (`ai.localix/turn`).

### Forms and links

A harness may ask a person to fill a form or open a link (`elicitation/create`, modes `form` and
`url`). A question tied to one of its sessions is put like a permission, to the watchers whose
device may answer and whose client named that mode under `capabilities.elicitation` at
`initialize`, the first answer the harness's. When a link's flow completes, the harness says
`elicitation/complete`, and every watcher of the session that takes links hears it. A question of
another mode is answered `-32602` to the harness; one asked of a turn that is cancelled is
answered `cancel`.

A question tied to a request rather than a session (`requestId`, before any session: a harness
signing a person in during `auth/login` asks for a link to open or a code to type) goes to the one
client the request was made for, and its `requestId` is that client's own id of its call. It is
put only when the request is one the daemon passed this harness for that client and still waits
on (`auth/login` and the other sign-in methods, `tool_call/cancel`, `terminal/cancel`), the
client named the mode, and its device still may make the call (`agents.login` for a sign-in,
`sessions.approve` for a session's call). The client's answer goes to the harness as it came; a
client that leaves or fails the question is answered `cancel` for it. The harness's
`elicitation/complete` of such a link goes to that client. Anything else tied to a request is
`-32602` to the harness, and at most 64 such questions are open at once.

A harness that stops waiting on a question of its own (a sign-in cancelled or ended, a session's
question it no longer needs) withdraws it with `$/cancel_request`. The daemon withdraws it from
every client it was put to with `$/cancel_request` under that client's id of the question, answers
the harness `-32800`, and drops a client's answer that comes later. This holds for permissions,
forms and links alike, tied to a session or to a request.

```jsonl acp-v2
{"jsonrpc":"2.0","id":17,"method":"auth/login","params":{"methodId":"device","_meta":{"ai.localix/harness":{"id":"example-agent"}}}}
{"jsonrpc":"2.0","id":"q-8","method":"elicitation/create","params":{"requestId":17,"mode":"url","elicitationId":"device-1","url":"https://example.com/device","message":"Open the link to sign in"}}
{"jsonrpc":"2.0","id":"q-8","result":{"action":"accept"}}
{"jsonrpc":"2.0","method":"elicitation/complete","params":{"elicitationId":"device-1"}}
{"jsonrpc":"2.0","id":"q-9","method":"elicitation/create","params":{"requestId":17,"mode":"form","message":"The code the page shows","requestedSchema":{"type":"object","properties":{"code":{"type":"string"}},"required":["code"]}}}
{"jsonrpc":"2.0","id":"q-9","result":{"action":"accept","content":{"code":"123456"}}}
{"jsonrpc":"2.0","id":17,"result":{}}
```

```jsonl acp-v2
{"jsonrpc":"2.0","id":"q-7","method":"elicitation/create","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","mode":"url","elicitationId":"sign-in-1","url":"https://example.com/sign-in","message":"Sign in to the service"}}
{"jsonrpc":"2.0","id":"q-7","result":{"action":"accept"}}
{"jsonrpc":"2.0","method":"elicitation/complete","params":{"elicitationId":"sign-in-1"}}
```

### Cancel

`session/cancel` is the one way a turn ends early. The harness ends it with an `idle`
`state_update` whose stop reason is `cancelled`. A client going away never cancels a turn: the
turn goes on, and its questions wait for a watcher. An application's own [question or
dialog](#system-sessions) is the exception, as nobody else would see what it asks. It needs
`sessions.cancel` in the session's folder and harness; as a notification has no answer, one from a
device without it does nothing (the daemon's log says `access.refused`), and a grant that says `ask`
counts as no. The prompts that wait
in the session's queue stand after it, however the turn ends, until a person lets them go on.

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "session/cancel",
  "params": { "sessionId": "6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03" }
}
```

Only the harness process ending fails a turn. Its questions are then cancelled, and the session
opens again in a new process on its next use.

One tool call or terminal the harness advertises it can stop (`capabilities.cancel` on it) is
stopped with `tool_call/cancel` or `terminal/cancel`, passed to the session's harness under its own
id; its answer comes back as it gave it (`-32602` for one unknown, ended or not cancellable). The
daemon answers `-32602` itself in a session not open in its harness, and a v1 harness, which has
neither method, `-32601`. Each needs `sessions.cancel`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":12,"method":"tool_call/cancel","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","toolCallId":"call-1"}}
{"jsonrpc":"2.0","id":12,"result":{}}
```

### The list

`session/list` is the sessions the daemon made for its clients (LXD-051): a session an agent has
of its own (begun in a terminal, another editor or tool) is never listed, and no harness's own
list is read, so the answer is whole at once, from the daemon's memory, for every session the
device may list; `cwd` filters by folder prefix, and a client that says its product is given that
product's ([Whose a session is](#whose-a-session-is)). A session made here is in it from its first turn
(see "Starting one"), and the daemon keeps it across restarts with what the list shows: its own
title (its harness's, else its first prompt's first line), when it was made, when the person last
wrote in it and when its last message came.

The list is ordered by when the person last wrote in a session, newest first: a session moves to
the top when a prompt is sent in it, and never on an answer, a turn's end, a title or an opening.
Each entry's `updatedAt` is when its last message came, the time to show; its `_meta` names its
harness, its turn's state, `ai.localix/origin` (`made`), the product that made it
(`ai.localix/product`, where one said its key), the program it is at work in (`ai.localix/app`, where
a client said one) and `ai.localix/times`: `promptedAt` (the
list's order) and `createdAt` (none for a session made before the daemon kept it). The answer's
`_meta` `ai.localix/list` carries the list's cursor:

```jsonl acp-v2
{"jsonrpc":"2.0","id":4,"method":"session/list","params":{"cwd":"/home/ana"}}
{"jsonrpc":"2.0","id":4,"result":{"sessions":[{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","cwd":"/home/ana/shop","title":"list the files","updatedAt":"2026-11-29T12:00:02.400Z","_meta":{"ai.localix/harness":{"id":"claude-acp","name":"Claude Code"},"ai.localix/turn":{"state":"idle","since":"2026-11-29T12:00:02.400Z"},"ai.localix/origin":"made","ai.localix/times":{"createdAt":"2026-11-29T11:58:40.120Z","promptedAt":"2026-11-29T12:00:00.000Z"}}}],"_meta":{"ai.localix/list":{"cursor":"Lm2pQ7xR4vNa:12"}}}}
```

A client keeps its list current with `_ai.localix/sessions/changed`, ordering it by `promptedAt`
so no row moves while a person looks, and after a reconnect asks `_ai.localix/sessions/since`
with the last cursor it had instead of reading the whole list. The list needs `sessions.read`.

### Opening a session again

`session/resume` opens a session this client is not watching, in any harness. `replayFrom` says
what history comes first; the daemon sends it to the asker alone, then `replay_complete`, then
the session's live updates, and answers with the options.

| `replayFrom`                                                | What comes before `replay_complete`                                                                                                                      |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| absent                                                      | nothing: the session opens with no history                                                                                                               |
| `{"type": "start"}`                                         | the whole history, as the harness replays it                                                                                                             |
| `{"type": "_ai.localix/tail", "turns": n, "bytes": b}`      | the newest `turns` turns (at most 1000) within `bytes` of updates (1 KiB to 16 MiB, 2 MiB when not said)                                                 |
| `{"type": "_ai.localix/after", "cursor": c, "tail": {...}}` | the updates after cursor `c`; if the daemon cannot resume from it, `_ai.localix/session/gap` and then the history (its newest part when `tail` is given) |
| `{"type": "_ai.localix/page", "turns": n, "bytes": b, "after": c}` | nothing: the history comes in the answer instead (below)                                                                                                 |

A cold open that shows the latest turns first:

```jsonl acp-v2
{"jsonrpc":"2.0","id":5,"method":"session/resume","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","cwd":"/home/ana/shop","mcpServers":[],"replayFrom":{"type":"_ai.localix/tail","turns":1}}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","update":{"sessionUpdate":"user_message_chunk","messageId":"lxd1-m3","content":{"type":"text","text":"list the files"},"_meta":{"ai.localix/place":{"turn":"4"}}}}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","update":{"sessionUpdate":"replay_complete"},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:9","ai.localix/history":{"older":"Kq3vX9mT2bLw.1.0","complete":true}}}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","update":{"sessionUpdate":"state_update","state":"idle","_meta":{"ai.localix/place":{"turn":"4"}}},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:10","ai.localix/at":1795953700000}}}
{"jsonrpc":"2.0","id":5,"result":{"configOptions":[{"type":"select","configId":"model","category":"model","name":"Model","currentValue":"claude-acp/fast","options":[{"groupId":"claude-acp","name":"Claude Code","options":[{"name":"Fast","value":"claude-acp/fast"}],"_meta":{"ai.localix/harness":{"id":"claude-acp","name":"Claude Code"}}}]}],"_meta":{"ai.localix/harness":{"id":"claude-acp","name":"Claude Code"}}}}
```

`ai.localix/history` on `replay_complete` says where older history can be read
(`_ai.localix/session/history` with `before` set to `older`) and whether the daemon keeps all of
it (`complete`). The daemon keeps that history in memory only, bounded (16 MiB or 20,000 updates a
session), and drops it with the daemon. Past the bound it gives up the heavy parts of the oldest
steps first and whole updates only when no step has any left, so what was said is kept longest.

Any of these bounds may say `"light": true`, and so may a page of older history. A light update is
one of a tool call or its terminal without its heavy parts: a text over 4 KiB is cut to its
beginning (a terminal's output to its end), a picture's `data` is empty, and a result said both in `content` and as `rawOutput` is
said once; a diff stays whole. The update's `ai.localix/left` says how many bytes were left out,
and [`_ai.localix/session/step`](#_ailocalixsessionstep) reads the step whole. `bytes` counts
updates as they are given, so a light page reaches much further back.

A client that comes back to a session it was following resumes after the last cursor it folded:

```json acp-v2
{
  "jsonrpc": "2.0",
  "id": 6,
  "method": "session/resume",
  "params": {
    "sessionId": "6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03",
    "cwd": "/home/ana/shop",
    "mcpServers": [],
    "replayFrom": {
      "type": "_ai.localix/after",
      "cursor": "Kq3vX9mT2bLw:9",
      "tail": { "turns": 20 }
    }
  }
}
```

A client that draws the history as one step takes it in the answer, with `replayFrom`
`_ai.localix/page`: `turns` and `bytes` bound it as a tail's do, and `after`, a cursor the client
holds, asks only for what came since. No history update and no `replay_complete` is sent; the
answer's `_meta` holds `ai.localix/page`, and every update after the page's `cursor` follows the
answer as a watcher's, so nothing falls between the page and the live updates and nothing comes
twice. `from` says whether the page takes the place of what the client held (`newest`: the
newest turns, a running turn's updates so far included) or follows it (`after`: the cursor was
resumed). A newest page of a running turn is bounded as any other: it ends with what is beside the
history, the turn's state last, and the turn's earlier part is read back as older history. A page
that holds something of a subagent announced before it begins with that subagent's
`subagent_update`, what every one before the page adds up to, and its state as last said; the
newest page begins so with each subagent still at work too, also when it holds nothing of it.
These come beyond `turns` and `bytes`, and `older` marks what it would without them. A page of a
chat whose turn ended with work going on beside it ends with that `state_update`, its `background`
in it. A
cursor the daemon cannot resume from is answered with the newest page, with no
`_ai.localix/session/gap`. When the harness replays the session first, the answer waits for its
answer. While a turn runs the harness is not asked for a page or a tail, as one of ACP v1 would have
to end the turn to give its history back. When the daemon does not hold that history, the page or
the tail is then what it saw since the session was last opened there, within the same bounds, its
`complete` false, and the harness is asked at the first opening after the turn. The whole history
(`start`) is asked for all the same; a harness of ACP v1 refuses it with `-32602` until the turn
ends. The session's options and commands are the answer's own (`configOptions`,
`availableCommands`), so a page has no `config_option_update` and no `available_commands_update`;
a client that comes back any other way is sent the last of each alone. Older history is read with
`_ai.localix/session/history`, `before` set to `older`.

A session the daemon remembers is answered at once, however it is asked for, also when its
harness does not have it open: a harness's process stops after a while nobody used it, and takes
seconds to start and open a session again. The daemon remembers a session while its history is in
memory, as much of it as the bound lets it keep, and the file its harness keeps it in is as the daemon's own work left it. The harness
then opens it behind the client: a prompt or an option set meanwhile waits for that, options or
commands it says otherwise than the answer did follow as `config_option_update` and
`available_commands_update`, and a harness that cannot open it (it is signed out) says so to the
next prompt. A session the daemon does not remember is answered the same way, a page or a tail of
it, when its harness reads a session back without opening it
([What the daemon asks of an agent](harnesses.md#what-the-daemon-asks-of-an-agent)); its options
and commands are then told once the harness has it open.

```jsonl acp-v2
{"jsonrpc":"2.0","id":7,"method":"session/resume","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","cwd":"/home/ana/shop","mcpServers":[],"replayFrom":{"type":"_ai.localix/page","turns":6,"bytes":393216}}}
{"jsonrpc":"2.0","id":7,"result":{"configOptions":[],"_meta":{"ai.localix/harness":{"id":"claude-acp","name":"Claude Code"},"ai.localix/page":{"from":"newest","updates":[{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","update":{"sessionUpdate":"user_message_chunk","messageId":"lxd1-m3","content":{"type":"text","text":"list the files"},"_meta":{"ai.localix/place":{"turn":"4"}}}}],"cursor":"Kq3vX9mT2bLw:9","older":"Kq3vX9mT2bLw.1.0","complete":true}}}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","update":{"sessionUpdate":"state_update","state":"idle","_meta":{"ai.localix/place":{"turn":"4"}}},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:10","ai.localix/at":1795953700000}}}
```

A v1 client's `session/load` is a resume with `{"type": "start"}`.

The agents keep a session only once it has a message (ACP v2 session setup, "Session lifecycle":
an agent may skip storing a session that was never prompted, and resuming one it no longer has
fails with `-32002`). So a session with no turn holds nothing in its harness, and a harness
started again (a new daemon on the same folder, as a client of `acp --embedded` starts one per
command, or its own process ended) no longer finds it. The daemon then makes it anew in the same
harness and folder, sets each option it had again where the new session still offers its value
(as this run last saw them, else as the harness last reported them), points its id at the new
session and answers the `session/resume` or `session/load` as for any session. A session that had
a turn and is not found is the harness's `-32002`, naming the daemon's id. Opening needs
`sessions.read`.

### Close and delete

`session/close` stops this client watching and answers `{}`. When the last watcher closes, its
turn is cancelled if that device may cancel; otherwise the turn goes on. A [system
session](#system-sessions) is deleted, and an application's dialog that stays (`aside`) is not.
`session/delete` cancels
a running turn, deletes the session in its harness, keeps nothing of it, and tells the other
clients (`sessions.delete`), but for an application's own, of which they never heard. A harness that
has no `session/delete` is asked to close the session and keeps its own copy; the daemon forgets it all the same.

```jsonl acp-v2
{"jsonrpc":"2.0","id":8,"method":"session/close","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03"}}
{"jsonrpc":"2.0","id":8,"result":{}}
{"jsonrpc":"2.0","id":9,"method":"session/delete","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03"}}
{"jsonrpc":"2.0","id":9,"result":{}}
```

## Devices and grants

Each connection is one device, and each request passes the gate against that device's grant,
read from `access.toml` on every call (S1 in `AGENTS.md`). A grant decides each capability
`allow`, `ask` or `deny`. The scoped ones count only inside the device's folders and harnesses.

| Capability           | What it covers                                                     | Scoped |
| -------------------- | ------------------------------------------------------------------ | ------ |
| `sessions.read`      | the list, a session's history, a turn as it streams, opening one   | yes    |
| `sessions.prompt`    | prompts and their attachments                                      | yes    |
| `sessions.approve`   | answering an agent's permission requests                           | yes    |
| `sessions.cancel`    | cancelling a turn                                                  | no     |
| `sessions.start`     | starting a session                                                 | yes    |
| `sessions.configure` | a session's options: its model and mode                            | yes    |
| `sessions.delete`    | deleting sessions                                                  | no     |
| `fs.browse`          | looking at folders on the machine (a folder picker)                | yes    |
| `files.read`         | listing and reading files, following their changes, git reads      | yes    |
| `files.write`        | making, renaming, moving and deleting files                        | yes    |
| `git.write`          | changing a folder's repository                                     | yes    |
| `usage.read`         | each harness's plan usage                                          | no     |
| `agents.login`       | signing a harness in or out                                        | no     |
| `mcp.local`          | naming a program to run here, or a loopback or private MCP address | no     |
| `terminals.shell`    | opening the person's own shell in a terminal                       | yes    |
| `computer.use`       | a turn's tool call using an approved app of this machine           | no     |
| `computer.locked`    | the same while the machine stays locked (with `computer.use`)      | no     |
| `daemon.update`      | updating the daemon and the harnesses                              | no     |
| `devices.manage`     | pairing, changing and revoking devices, answering their asks       | no     |
| `account.manage`     | signing the machine in to a Localix Account, or out                | no     |

The built-in profiles: `owner` allows everything but `terminals.shell`, `computer.use` and
`computer.locked`; `full` everything but `devices.manage`, `account.manage`, `terminals.shell`,
`computer.use` and `computer.locked`; `work`, a day's work in the device's folders, allows
`sessions.read`, `sessions.prompt`, `sessions.approve`, `sessions.cancel`, `sessions.start`,
`sessions.configure`, `fs.browse`, `files.read`, `files.write`, `git.write` and `usage.read`, and
nothing that administers the machine, signs an agent in or runs a local program; `chat` allows `sessions.read`,
`sessions.prompt`, `sessions.approve`, `sessions.cancel`, `sessions.start`, `files.read` and
`usage.read`; `approver` allows `sessions.read`, `sessions.approve` and `sessions.cancel`; `viewer`
allows `sessions.read`, `files.read` and `usage.read`. No profile allows `terminals.shell`: a shell
does anything the person can, so a device with a role asks a manager for it each time unless
`access.toml` allows or denies it by name (an "always" answer, or `_ai.localix/devices/set`'s
`shell`, writes it there). The
one exception is `local` while the file does not list it: it may do everything, a shell too, since
only the person's own programs reach the daemon's socket (0600) and they already run as them; but
not use the computer, which no built-in grant allows (a program on the socket is not the person at
the machine). A grant from a daemon before `computer.use` and `computer.locked` that leaves them out
reads them as `deny`. A
person's own profile extends one and lists what it allows, asks and denies (deny over ask over
allow):

```toml access
[defaults]
pairing_profile = "chat"
ask_timeout_seconds = 60

[profiles.reviewer]
extends = "viewer"
ask = ["sessions.prompt"]
folders = ["~/code"]

[devices.web-3fa2c9d1]
name = "Phone"
profile = "reviewer"
```

Three methods belong to one device rather than to a capability, whatever `access.toml` grants:
`_ai.localix/browser/serve` only to `browser`, the extension the daemon was started for, and
`_ai.localix/browser/call` and `_ai.localix/mcp/serve` only to `local`, the person at this machine. A phone or a page given
the `owner` profile still never drives the Chrome on the desk. Any other device is refused
`-32003` with the reason `not-granted` and no capability.

A call refused for want of a capability is `-32003`, its `data` the capability and why:

```json acp-v2 session/new
{
  "jsonrpc": "2.0",
  "id": 2,
  "error": {
    "code": -32003,
    "message": "this device may not do that (sessions.start)",
    "data": { "capability": "sessions.start", "reason": "not-granted" }
  }
}
```

| `reason`        | Meaning                                                             |
| --------------- | ------------------------------------------------------------------- |
| `not-granted`   | the grant does not allow it                                         |
| `denied`        | it was asked about and a manager said no                            |
| `timeout`       | nobody answered the ask in time (60 s unless `access.toml` says)    |
| `nobody-to-ask` | the grant says ask, and no device that manages devices is connected |
| `revoked`       | the device was revoked while the call waited                        |
| `no-role`       | a device of the account this machine has given no role yet          |
| `not-here`      | only a client on the computer itself may do it, whatever the grant  |

A device of the account's trust log that `access.toml` does not list has no role on the machine
unless `[defaults] account_profile` gives the account's devices one: it connects, `initialize`
answers with its grant every capability `deny` and `noRole: true`, and every call that needs a
capability is refused `no-role`, so a client says it is not allowed on this machine yet. A manager
gives it a role at approval (`_ai.localix/trust/approve`'s `grant`) or later
(`_ai.localix/devices/set`); the device's connections hear `_ai.localix/access/changed` and work
from then on.

A device revoked or narrowed out loses its connections at once; a link stream closes with
`4403 revoked`. What the daemon had for such a connection and had not yet handed its transport is
dropped, never written after the revocation.

A device whose grant narrows keeps its connections, is told `_ai.localix/access/changed`, and
leaves every session the new grant does not cover: it is sent none of their updates or
questions from then on. In a session it still watches, a question it may no longer answer is taken
back from it (`$/cancel_request`), an answer it sends after is ignored, and the question waits for
a device that may. What it asked before and still waits, for a session to open or to be made, is
decided again as it is taken up, by all the call needs: one the new grant does not let it do is
refused `-32003`, and the client is sent nothing of a session the new grant does not cover. That is
decided on the device's grant whether or not the connection is still there: a prompt of a client
that left goes on, and one of a device revoked or narrowed out since does not.

A client that reads slowly, or stops reading, holds no one else: what it has not read waits for it
alone. A connection is closed when something waits for it and its transport took nothing for 10
seconds, when what it is to read next has waited a minute, or when 64 MiB wait. Its turns go on;
the client reconnects and resumes from its cursors as after any close. On a link stream what waits
is what the device has granted no credit for ([channels.md](channels.md#credit)): the stream closes
`1001` when none of it left for a minute, or when 64 MiB wait.

An answer's text is sent as the harness says it. Pieces of one message that follow each other
within 12 milliseconds are sent as one update, so a harness that sends a word at a time costs a
client an update a frame at most.

### Asks

When a grant says `ask`, the call waits while the daemon asks every connected client whose device
manages devices and that advertised the extension. It never asks the device that called, and an
answer from a device that has since lost `devices.manage` counts as none. The first answer wins
and the others are withdrawn with `$/cancel_request`. `once` lets that call on; `session` holds
for every call of that connection until it closes; `always` does too, and is written into
`access.toml`, the capability put on the device's `allow` list. Either yes ends as the device's
own decision for the capability changes: one put back to `ask` is asked about at its next use, on
the connections open then too. A yes does not let on a call the device's grant has come to deny
meanwhile: it is refused (`not-granted`), and nothing is written.

```jsonl acp-v2
{"jsonrpc":"2.0","id":3,"method":"_ai.localix/access/ask","params":{"device":{"id":"web-3fa2c9d1","name":"Phone"},"capability":"sessions.prompt","target":{"folder":"/home/ana/code/site","harness":"claude-acp"},"method":"session/prompt"}}
{"jsonrpc":"2.0","id":3,"result":{"answer":"once"}}
```

`answer` is `once`, `session`, `always` or `deny`.

## Methods of the extension

Every method below takes params with an optional `_meta` and answers a result with an optional
`_meta`. "Needs" is the capability the gate checks (scoped ones against `root` or the session);
"free" methods pass for every device. Paths inside a `root` are relative to it and may not leave
it; a `root` is an absolute path to a folder that exists and is not the daemon's own (else
`-32602`).

### `_ai.localix/harnesses/list`

Every harness the daemon knows, as it last checked them: the command it looks for (by its name
alone, never its folders, and without the extension Windows runs it by: `my-agent`, not
`my-agent.cmd`), the version found and the one it was tested with, and lines to install or upgrade it for a person to copy (the
daemon never runs them). Free.

```jsonl acp-v2
{"jsonrpc":"2.0","id":10,"method":"_ai.localix/harnesses/list","params":{}}
{"jsonrpc":"2.0","id":10,"result":{"harnesses":[{"id":"claude-acp","name":"Claude Code","state":"ready","source":"installed"},{"id":"my-agent","name":"My agent","state":"outdated","source":"config","command":"my-agent","found":"1.2.0","tested":"1.4.0","upgrade":"npm install -g my-agent@1.4.0","url":"https://example.com/my-agent"}]}}
```

`state` is `ready`, `outdated` (older than tested; it still runs), `missing` (its command is not
found) or `unsupported` (it speaks neither ACP v1 nor v2). `source` is `installed` (from the
registry), `config` (`harnesses.toml`) or `detected` (found on PATH). An `icon` is a standalone
SVG to draw as an image. `removable` is `true` for a harness `harnesses/remove` takes away (one
added from the registry, or a whole entry of `harnesses.toml`) and absent for any other (one
found on PATH, or an `extends` entry under an id of its own): a client offers to remove only
those. `authMethods`, once the daemon has started the harness, are the ways it
signs in, as its own `initialize` said: each an `id` for `auth/login`, a `name`, and a `kind`
(`agent`: the harness signs the person in itself when asked, perhaps asking the client a link or a
form on the way, [Forms and links](#forms-and-links); `terminal`: the person runs its command in a
terminal; `other`). A `terminal` method is never passed to `auth/login`: a client runs it by
opening a terminal the daemon keeps, `_ai.localix/terminals/open` with source
`{"kind":"signIn","harnessId":…,"methodId":…}` ([terminals.md](terminals.md)), which needs
`agents.login`. The daemon starts the harness's own program with the method's arguments and
variables; the client sees its screen and types into it, from this machine or over the link, and
never learns its argv or environment. A zero exit status is a sign-in made; then `auth/status`
says so.
`preparing`, when the daemon is making harnesses ready, is where that stands, as
`harnesses/preparing` (below) last told it.

### `_ai.localix/harnesses/refresh`

Checks every harness again now (commands on PATH, their versions) and answers the new list with
the ids whose state changed. Asked by a client, never run on a timer. Needs `sessions.start`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":11,"method":"_ai.localix/harnesses/refresh","params":{}}
{"jsonrpc":"2.0","id":11,"result":{"harnesses":[{"id":"claude-acp","name":"Claude Code","state":"ready","source":"installed"},{"id":"my-agent","name":"My agent","state":"ready","source":"config","command":"my-agent","found":"1.4.0","tested":"1.4.0"}],"changed":["my-agent"]}}
```

### `_ai.localix/harnesses/available`

Every agent the ACP registry lists, fetched now: how each would be installed on this machine
(`install`), or why it cannot be (`unavailable`), and whether it is `added`. An `icon` is there
when the daemon keeps one. The list comes in the order to offer it: the agents of the daemon's
`crates/registry/data/rank.json` first, in its order (the best known, by the names people know them
by, each with its icon), then the rest as the
registry lists them; a client keeps that order. Needs `daemon.update`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":13,"method":"_ai.localix/harnesses/available","params":{}}
{"jsonrpc":"2.0","id":13,"result":{"agents":[{"id":"example-agent","name":"Example Agent","version":"2.12.1","description":"An agent","install":"npm package, SHA-512 checked, run with node","added":false}]}}
```

### `_ai.localix/harnesses/add`

Installs one of the registry's agents as a harness, as `localixd harness add` does, then checks
the harnesses again and answers the new list with the ids whose state changed, and `notes` the
person should know. Its step is told to every client as `harnesses/preparing` (`kind`
`install`). `force` installs it again when it is added already. One change runs at a time,
between the checks. `-32602` when it may not be added as asked (an id the registry does not list,
one added already, one this machine cannot run); `-32603` when the registry or its build could
not be fetched or checked. Needs `daemon.update`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":14,"method":"_ai.localix/harnesses/add","params":{"id":"example-agent"}}
{"jsonrpc":"2.0","id":14,"result":{"harnesses":[{"id":"example-agent","name":"Example Agent","state":"ready","source":"installed","removable":true}],"changed":["example-agent"],"notes":[]}}
```

With `command`, it adds any ACP agent by its command, one the registry need not list, and the
registry is not read: `id` is the new harness's (lowercase letters, digits and dashes, starting
with a letter), `command.name` what to call it (1 to 80 characters), `command.argv` its literal
argv, never a shell (the command first: an absolute path or a bare name looked up on PATH, never
a relative path), and `command.env` the variables set for it (names `[A-Z_][A-Z0-9_]*`). It is
written into the person's `harnesses.toml` as a whole entry, after their other entries and with
every comment kept, its command as the one it `requires`; the answer is the same as for a registry
agent. A command not found on PATH is written all the same: the harness reads `missing` until it
is installed, and `notes` says so. `-32602` for an id another source or entry already gives
(`force` replaces only a whole entry of `harnesses.toml` with that id, never an `extends` or
`disabled` one, an agent added from the registry or one found on PATH) and for a command the
contract refuses; `-32603` when `harnesses.toml` cannot be read, does not parse or cannot be
edited in place. A `command` names a program this machine will run, so with it the call needs
`mcp.local` beside `daemon.update` (`-32003` without it); an agent of the registry does not.

```jsonl acp-v2
{"jsonrpc":"2.0","id":16,"method":"_ai.localix/harnesses/add","params":{"id":"my-agent","command":{"name":"My agent","argv":["my-agent","--acp"],"env":{"MY_AGENT_MODE":"acp"}}}}
{"jsonrpc":"2.0","id":16,"result":{"harnesses":[{"id":"my-agent","name":"My agent","state":"missing","source":"config","command":"my-agent","removable":true}],"changed":["my-agent"],"notes":["my-agent is not found here, so my-agent reads missing until it is installed"]}}
```

### `_ai.localix/harnesses/remove`

Takes away a harness whose `removable` is `true`, and answers the list checked again: one no
process of which runs is gone from it, its id among `changed`. A whole entry of `harnesses.toml`
is taken out of the file with its own comments, the rest of the file as the person wrote it; an
agent added from the registry goes with its builds. `-32602` for any other: an `extends` or
`disabled` entry (only the person edits those, in the file), one found on PATH, one unknown.
Needs `daemon.update`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":15,"method":"_ai.localix/harnesses/remove","params":{"id":"example-agent"}}
{"jsonrpc":"2.0","id":15,"result":{"harnesses":[],"changed":["example-agent"]}}
```

### Signing a harness in

ACP's sign-in methods are passed through to the harness a client names in
`_meta["ai.localix/harness"]` (else the default harness), started for it when it is not running:
`auth/login` (with one of the harness's `authMethods`), `auth/logout`, `auth/status`,
`providers/list`, `providers/set` and `providers/disable`. The harness's answer comes back as it
said it, its error too. Each needs `agents.login` on that harness. What a harness says of its
sign-in unasked, `auth/status_update`, is told to every client whose device may sign it in, with
the harness's id in `_meta["ai.localix/harness"]`. The daemon reads no credential and keeps
nothing of what crosses.

```jsonl acp-v2
{"jsonrpc":"2.0","id":16,"method":"auth/status","params":{"_meta":{"ai.localix/harness":{"id":"example-agent"}}}}
{"jsonrpc":"2.0","id":16,"result":{"state":"unauthenticated"}}
{"jsonrpc":"2.0","id":17,"method":"auth/login","params":{"methodId":"browser","_meta":{"ai.localix/harness":{"id":"example-agent"}}}}
{"jsonrpc":"2.0","method":"auth/status_update","params":{"state":"authenticated","_meta":{"ai.localix/harness":{"id":"example-agent"}}}}
{"jsonrpc":"2.0","id":17,"result":{}}
```

A harness that signs in in a terminal lists the method as `terminal` (its detail's
`authMethods`, [`_ai.localix/harnesses/list`](#ai-localix-harnesses-list)); the client opens it as
a terminal, shows the person its screen, and asks `auth/status` once its program has ended with
status 0:

```json localix HarnessAuthMethod
{ "id": "subscription", "name": "Subscription", "kind": "terminal" }
```

```jsonl acp-v2
{"jsonrpc":"2.0","id":18,"method":"_ai.localix/terminals/open","params":{"source":{"kind":"signIn","harnessId":"example-agent","methodId":"subscription"},"cwd":"/home/ana","cols":100,"rows":30}}
{"jsonrpc":"2.0","id":18,"result":{"terminalId":"5f1c2a9e0b7d4c31-2"}}
```

A terminal method may say how it signs in, as the harness's definition declares it (`signIn`,
[harnesses](harnesses.md#signin-how-a-terminal-sign-in-ends)): `flow`, the way the method as
given ends, and `flows`, the ways a client may ask for. A flow is `browser` (a page whose sign-in
ends on the machine's loopback, so only a browser on that machine finishes it), `device` (a code
the program shows, typed on a page on any device), `paste` (a page on any device gives a code
that is pasted back into the program) or `key` (a credential typed into the program); the list is
open, and a flow a client does not know is one it cannot carry out. A client never learns what a
flow changes in the program.

```json localix HarnessAuthMethod
{
  "id": "copilot-login",
  "name": "Log in with Copilot CLI",
  "kind": "terminal",
  "flows": ["device", "browser"]
}
```

`_ai.localix/terminals/open` with source `signIn` takes `flow`, one of the method's `flows`; a flow
the method does not declare, or a `flow` with another source, is `-32602`. With none named the
daemon chooses by where the client is: a client on this machine (the `local` device, or a
browser of this machine's, `browser`) gets `browser`; a client on any other device, over the
relay link or not, gets `device`, else `paste`; and either gets the method as given when nothing
it prefers is declared. The answer's `flow` says which runs, absent when the method declares
none:

```jsonl acp-v2
{"jsonrpc":"2.0","id":19,"method":"_ai.localix/terminals/open","params":{"source":{"kind":"signIn","harnessId":"example-agent","methodId":"copilot-login"},"cols":100,"rows":30}}
{"jsonrpc":"2.0","id":19,"result":{"terminalId":"5f1c2a9e0b7d4c31-3","flow":"device"}}
```

A sign-in's terminal is the connection's that opened it alone: no other connection, of another
device or of the same one, lists it, attaches to it, reads its screen or text, or types into it,
whatever its grant (`-32003`), and nothing of its screen reaches another client. When that
connection goes, its program is ended, as is one whose device is refused `agents.login` from then
on. Its program's output is never written to the daemon's log, and the log cuts out an OAuth
return's `code=` and `state=` and a device flow's `device_code=` and `user_code=` wherever they
appear.

A harness that speaks ACP v1 and does not say `auth.status` is answered `auth/status` by the
daemon itself, `{"state":"unknown"}`, rather than refused: the client tells the person the
sign-in finished and that the harness cannot say its state, instead of waiting.

A harness with no browser of its own asks the client a link and a code during `auth/login`
([Forms and links](#forms-and-links)), so a client on another machine signs it in the same way.

A client stops a sign-in it no longer waits for (a browser sign-in the person gave up on) as it
would any request: `$/cancel_request` with its own id of the call,
`{"jsonrpc":"2.0","method":"$/cancel_request","params":{"requestId":17}}`. The daemon sends the
harness `$/cancel_request` for its own request, answers the call `-32800` at once
(`{"jsonrpc":"2.0","id":17,"error":{"code":-32800,"message":"Request cancelled"}}`), and drops
whatever the harness answers later. A client that disconnects in the middle of a sign-in cancels
it at the harness in the same way. This holds for each of the sign-in methods above. A cancel
that names a call already answered, or another connection's call, does nothing.

### `_ai.localix/files/list`

The entries of one folder inside a root, folders first, each by name; at most 5000, then
`truncated`, and `more` says how many were left out. `modified` is milliseconds since the
epoch. A link is listed as a link, and its `target` says what it leads to (`dir` for a link a
tree opens as a folder), absent when it leads nowhere. Needs `files.read`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":12,"method":"_ai.localix/files/list","params":{"root":"/home/ana/shop","path":"src"}}
{"jsonrpc":"2.0","id":12,"result":{"entries":[{"name":"lib","kind":"dir","modified":1795953000000},{"name":"main.ts","kind":"file","size":15,"modified":1795953100000}],"truncated":false}}
```

### `_ai.localix/files/read`

One file: its text when it is UTF-8 and at most 4 MiB, and always its size, modification time and
SHA-256. `binary` or `tooLarge` say why there is no text. With `"bytes": true` the answer also
carries the file's bytes as `data` (base64, standard alphabet and padding) whatever they are,
while the file is at most 4 MiB: what a client attaches of an image. Needs `files.read`; a
missing file is `-32002`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":13,"method":"_ai.localix/files/read","params":{"root":"/home/ana/shop","path":"src/main.ts"}}
{"jsonrpc":"2.0","id":13,"result":{"size":15,"modified":1795953100000,"hash":"3879a5d930ae1999b278a3a498f7de3fd83ba8dae59330fcfa2db31c103ac21d","text":"console.log(1)\n","binary":false,"tooLarge":false}}
```

A larger file's bytes, a video or a sound, are read a slice at a time: with `"bytes": true`,
`offset` (the first byte, 0 when absent) and `length` (1 to 4 MiB, 4 MiB when absent) answer at
most `length` bytes from `offset` as `data` (fewer near the end, none past it), with the whole
file's `size` and `modified`, and no `text` and no `hash`, which only a read of all of it gives;
`binary` is said of the slice. The daemon reads that slice alone, never the rest of the file. A
client reading slices compares `size` and `modified` to tell the file changed between them.
`offset` or `length` without `bytes` is refused with `-32602`. Over a stream of channels a device
reads such a file as plain bytes instead, beside its messages and under the same right
([channels.md](channels.md#files)).

```jsonl acp-v2
{"jsonrpc":"2.0","id":14,"method":"_ai.localix/files/read","params":{"root":"/home/ana/shop","path":"demo.mp4","bytes":true,"offset":4194304,"length":4}}
{"jsonrpc":"2.0","id":14,"result":{"size":7900000,"modified":1795953100000,"data":"AAAAGA==","binary":true,"tooLarge":false}}
```

### `_ai.localix/files/write`

Writes a file whole, atomically. The content is exactly one of `text`, written as its UTF-8 bytes,
and `data`, any bytes (a PDF, an image, an archive) in base64 with the standard alphabet and its
`=` padding. `base` is the hash the write replaces, or `null` for a file that must not exist yet.
A file changed since is left as it is and the write refused with `-32010`. The answer's `hash` is
the SHA-256 of the bytes written, the one `files/read` gives. Needs `files.write`.

A message from a client is at most 32 MiB, so `data` is at most 32 MiB of base64, a file of 24
MiB; in practice a little less, since the message carries the root and the path too. Both
contents, neither, or `data` that is not base64 as an encoder writes it (no line breaks, unused
bits zero) is refused with `-32602`, and its `data` says why.

```jsonl acp-v2
{"jsonrpc":"2.0","id":14,"method":"_ai.localix/files/write","params":{"root":"/home/ana/shop","path":"src/main.ts","text":"console.log(2)\n","base":"3879a5d930ae1999b278a3a498f7de3fd83ba8dae59330fcfa2db31c103ac21d"}}
{"jsonrpc":"2.0","id":14,"result":{"hash":"7a5499dd2b4d51216a401cb51ea0e59154c300e95047683ea2e5fb04568a68f6","size":15}}
{"jsonrpc":"2.0","id":15,"method":"_ai.localix/files/write","params":{"root":"/home/ana/shop","path":"src/main.ts","text":"console.log(3)\n","base":null}}
{"jsonrpc":"2.0","id":15,"error":{"code":-32010,"message":"the file changed since the version given","data":{"path":"src/main.ts","kind":"conflict"}}}
{"jsonrpc":"2.0","id":16,"method":"_ai.localix/files/write","params":{"root":"/home/ana/shop","path":"docs/brief.pdf","data":"JVBERgD//oAK","base":null}}
{"jsonrpc":"2.0","id":16,"result":{"hash":"6e5d110c14584ed3d6a06559e2da8f6ea25c6675ca23001abf751eb7e92760c4","size":9}}
```

A write that gives both `text` and `data` is answered:

```json acp-v2 _ai.localix/files/write
{
  "jsonrpc": "2.0",
  "id": 17,
  "error": {
    "code": -32602,
    "message": "Invalid params",
    "data": "two contents: give `text` or `data`, not both"
  }
}
```

### `_ai.localix/files/mkdir`, `files/rename`, `files/copy`, `files/delete`

`mkdir` makes a folder and the folders above it that are missing. `rename` moves a file, folder or
link inside the root, never over something that exists; a link moves as a link. `copy` copies a
file with its bytes and access, a folder with what it holds, or a link as a link (on Windows, a
copy of the file it leads to), inside the root and never over something that exists (`exists`)
nor a folder into itself (`outside`). The whole entry is looked at first and refused before
anything is written when it holds a named pipe, a socket or a device (`not-a-file`, which a read
could wait on forever) or more than a copy carries: folders over 64 deep, over 10 000 entries or
over 1 GiB of files (the machine's refusal). Each new entry is made only where nothing is, so a
name taken meanwhile stops the copy there and what was copied before it stays; a file is copied
at most at the length it had when looked at. `delete` removes
a file, a link (never what it points to) or a folder, for good, and a folder with anything in it
needs `recursive`; with `trash: true` it moves the entry, a folder whole, to the person's trash
instead, where they can put it back (Finder's on macOS, the freedesktop.org one on Linux, the
Recycle Bin on Windows, which only a fixed drive has: on another the delete is refused, the entry
left in place). The client confirms a delete first. Each needs
`files.write` and answers `{}`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":16,"method":"_ai.localix/files/mkdir","params":{"root":"/home/ana/shop","path":"src/util"}}
{"jsonrpc":"2.0","id":16,"result":{}}
{"jsonrpc":"2.0","id":17,"method":"_ai.localix/files/rename","params":{"root":"/home/ana/shop","from":"src/util","to":"src/helpers"}}
{"jsonrpc":"2.0","id":17,"result":{}}
{"jsonrpc":"2.0","id":20,"method":"_ai.localix/files/copy","params":{"root":"/home/ana/shop","from":"src/helpers","to":"src/helpers-copy"}}
{"jsonrpc":"2.0","id":20,"result":{}}
{"jsonrpc":"2.0","id":18,"method":"_ai.localix/files/delete","params":{"root":"/home/ana/shop","path":"src/helpers","recursive":true}}
{"jsonrpc":"2.0","id":18,"result":{}}
{"jsonrpc":"2.0","id":19,"method":"_ai.localix/files/delete","params":{"root":"/home/ana/shop","path":"notes.md","trash":true}}
{"jsonrpc":"2.0","id":19,"result":{}}
```

A refused files call is `-32602` with `data.kind`: `outside` (the path leaves the root, or reaches
the daemon's own folder, or the call would write or put something in a git folder), `not-a-file`,
`not-a-folder`, `exists` or `not-empty`; a missing entry is `-32002`. A root that came to lead to
another folder between the check of the device's access and the call is `-32602` ("the folder
changed"), as for a git call, a terminal or a session, and the call may be sent again. A root above
the daemon's folder lists its name and nothing in it, and a folder that holds it is not moved,
copied or deleted, nor is a link the daemon goes by to its folder.

What a `.git` holds decides what git runs and which repository answers, so git alone changes it:
`write`, `mkdir` and the `to` of `rename` and `copy` are refused as `outside` when they name a
`.git` (a folder, or the file a worktree has), something in one, or a link that leads there, the
root counted. Any case of the name is that name. The same holds in a git folder of another name (a
`.bare` that a `.git` file leads to, a worktree's own folder): a folder that holds `objects` and
`refs`, or `HEAD` and `commondir`, is taken for one, and a call that would put one of the two
beside the other is refused as well. Reading a git folder, deleting it or a part of it, and moving
or copying it to another name are as for any entry. `write`, `mkdir`, `rename` and `copy` in one
root, or in a root and one inside it, are carried out one at a time, in the order they came, so a
client may send the next without waiting for the answer to the one before. A change the owner is
asked about first takes its place when they say yes: those sent after it do not wait for the answer.
Reads and deletions are in no order with them: send one that depends on a change after its answer.
A change that waited a minute for those before it fails, and so does one that ran a minute, the next
then waiting until it has really ended. One still waiting goes with its device's access: revoked or
narrowed out of the folder, the device has none of them made (`-32003`).

### `_ai.localix/files/search`

Files and folders whose names match `query`, best first, at most `limit` (50 unless said, 200 at
most). In a repository it searches the files git lists (tracked, and untracked ones not ignored);
elsewhere a bounded walk that skips `.git` and `node_modules`. An empty query answers the shortest
paths. Needs `files.read`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":19,"method":"_ai.localix/files/search","params":{"root":"/home/ana/shop","query":"main","limit":10}}
{"jsonrpc":"2.0","id":19,"result":{"matches":[{"path":"src/main.ts","kind":"file"}],"truncated":false}}
```

### `_ai.localix/files/watch` and `files/unwatch`

`watch` sends this connection `_ai.localix/files/changed` for the root until it unwatches or goes
away; watching a root already watched does nothing more. `watch` needs `files.read`; `unwatch` is
free. Both answer `{}`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":20,"method":"_ai.localix/files/watch","params":{"root":"/home/ana/shop"}}
{"jsonrpc":"2.0","id":20,"result":{}}
{"jsonrpc":"2.0","method":"_ai.localix/files/changed","params":{"root":"/home/ana/shop","dirs":["src"],"git":false}}
{"jsonrpc":"2.0","id":21,"method":"_ai.localix/files/unwatch","params":{"root":"/home/ana/shop"}}
{"jsonrpc":"2.0","id":21,"result":{}}
```

### `_ai.localix/git/status`, `git/diff`, `git/branches`, `git/log`

The folder's repository, read with the person's own git. Every git call covers the folder and what
is under it: a folder inside a repository sees only its own files, and paths, asked and answered,
are the folder's. A file monitor the repository's config names is not started, for these calls and
for `files/search`, nor is what checks a commit's signature; its other programs are the person's to
keep (a clean filter runs in a `status` or a `diff` as it does in their terminal). A bare
repository, or a folder laid out as one, is no repository here (with git 2.38 or later). `status`
gives the branch, the distance from its upstream and every changed file under the folder (5000 at
most; a folder that is a repository of its own is no change of this one, and `repositories` lists
it); with `counts`, each file's lines `staged` and `changed` (`added`, `removed`; none for a binary
file); with `ignored`, what git ignores under the folder, its ignored folders whole. It also says
the operation the repository is in the middle of (`operation`: `merge`, `rebase`, `cherry-pick`,
`revert` or `bisect`), the `remote` a push goes to with its fetch address (`remoteUrl`, any user
name and password of a URL left out) and the branch that remote's `HEAD` names (`defaultBranch`).
`diff` gives one file's unified diff: the work tree against the index, or with `staged` the index
against the head; an untracked file is its whole text as added (2 MiB at most). With `whole` the
file is shown whole around its changes, and `from` names where a staged rename came from. `branches`
lists the local branches, the one checked out and how far each is from its upstream. `log` gives a
page of the commits reachable from the head, newest first: `skip` of them left out, at most `limit`
(50 unless said, 200 at most), `more` when there are others after. Each needs `files.read`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":22,"method":"_ai.localix/git/status","params":{"root":"/home/ana/shop"}}
{"jsonrpc":"2.0","id":22,"result":{"repository":true,"branch":"main","head":"9f2c1e7","ahead":0,"behind":0,"files":[{"path":"new.txt","index":"untracked","worktree":"untracked"}],"truncated":false}}
{"jsonrpc":"2.0","id":23,"method":"_ai.localix/git/diff","params":{"root":"/home/ana/shop","path":"new.txt"}}
{"jsonrpc":"2.0","id":23,"result":{"diff":"diff --git a/new.txt b/new.txt\nnew file mode 100644\n--- /dev/null\n+++ b/new.txt\n@@ -0,0 +1 @@\n+hello\n","truncated":false}}
{"jsonrpc":"2.0","id":24,"method":"_ai.localix/git/branches","params":{"root":"/home/ana/shop"}}
{"jsonrpc":"2.0","id":24,"result":{"repository":true,"current":"main","branches":[{"name":"main","head":"9f2c1e7","upstream":"origin/main","ahead":0,"behind":0,"gone":false}],"truncated":false}}
{"jsonrpc":"2.0","id":25,"method":"_ai.localix/git/log","params":{"root":"/home/ana/shop","limit":1}}
{"jsonrpc":"2.0","id":25,"result":{"commits":[{"hash":"9f2c1e7a4b3d","subject":"first","author":"Ana","date":"2026-11-29T11:58:00Z"}],"more":true}}
```

A folder that is no repository answers `repository: false`.

### `_ai.localix/git/stage`, `git/unstage`, `git/commit`, `git/checkout`, `git/discard`

`stage` puts the paths as they are in the work tree into the index, deletions included;
`unstage` takes them out of the index back to the head. `commit` commits what is staged with the
person's own identity and hooks and answers the commit. `checkout` switches to an existing local
branch. `discard` throws away the work tree changes of the paths: a tracked file goes back to the
index, an untracked one is deleted; the client confirms first. A call names 1 to 1000 paths. Each
needs `git.write`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":26,"method":"_ai.localix/git/stage","params":{"root":"/home/ana/shop","paths":["new.txt"]}}
{"jsonrpc":"2.0","id":26,"result":{}}
{"jsonrpc":"2.0","id":27,"method":"_ai.localix/git/commit","params":{"root":"/home/ana/shop","message":"add new.txt"}}
{"jsonrpc":"2.0","id":27,"result":{"commit":"4e8a0c2b9d1f"}}
{"jsonrpc":"2.0","id":28,"method":"_ai.localix/git/commit","params":{"root":"/home/ana/shop","message":"again"}}
{"jsonrpc":"2.0","id":28,"error":{"code":-32011,"message":"nothing is staged to commit","data":{"kind":"nothing-staged","message":"nothing is staged to commit"}}}
{"jsonrpc":"2.0","id":29,"method":"_ai.localix/git/checkout","params":{"root":"/home/ana/shop","branch":"feature"}}
{"jsonrpc":"2.0","id":29,"error":{"code":-32011,"message":"changes in the work tree would be lost: commit, stash or discard them first","data":{"kind":"would-overwrite","message":"changes in the work tree would be lost: commit, stash or discard them first","paths":["src/main.ts"]}}}
{"jsonrpc":"2.0","id":30,"method":"_ai.localix/git/unstage","params":{"root":"/home/ana/shop","paths":["src/main.ts"]}}
{"jsonrpc":"2.0","id":30,"result":{}}
{"jsonrpc":"2.0","id":31,"method":"_ai.localix/git/discard","params":{"root":"/home/ana/shop","paths":["src/main.ts"]}}
{"jsonrpc":"2.0","id":31,"result":{}}
```

`stage`, `unstage` and `discard` take `all: true` instead of `paths` for everything under the
folder: one of the two, else `-32602`. `discard` with `trash: true` moves untracked files to the
person's trash rather than deleting them. `commit` with `amend` makes the last commit again, its
message kept when none is given (a new commit needs one), and with `all` stages every tracked file
under the folder first.

```jsonl acp-v2
{"jsonrpc":"2.0","id":32,"method":"_ai.localix/git/discard","params":{"root":"/home/ana/shop","all":true,"trash":true}}
{"jsonrpc":"2.0","id":32,"result":{}}
{"jsonrpc":"2.0","id":33,"method":"_ai.localix/git/commit","params":{"root":"/home/ana/shop","amend":true}}
{"jsonrpc":"2.0","id":33,"result":{"commit":"7b31d0e4a2c9"}}
```

Git's refusals are `-32011` with `data.kind`: `not-a-repository`, `nothing-staged`,
`no-identity`, `unknown-branch`, `would-overwrite` (with the `paths`), `stale`, `no-remote`,
`no-commit`, `no-git` (git is not installed where the daemon looks for it) or `failed`, which carries the end of what git said as `output` (its last 200 lines).
A branch name git would not take, or a path outside the root, is `-32602`.

### `_ai.localix/git/apply`

One change block of a file's diff staged, unstaged or reverted (`action`: `stage`, `unstage`,
`revert`), as the client saw it in `git/diff`: its `oldStart`, `oldLines`, `newStart`,
`newLines` and its `lines`, each with its `+`, `-` or space. The daemon finds that block in the
file's diff as it is now and applies it alone; a block no longer there is refused as `stale`, and
the client reads the diff again. `from` names where a staged rename came from. Needs `git.write`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":34,"method":"_ai.localix/git/apply","params":{"root":"/home/ana/shop","path":"src/main.ts","action":"stage","block":{"oldStart":3,"oldLines":1,"newStart":3,"newLines":1,"lines":["-const port = 80","+const port = 8080"]}}}
{"jsonrpc":"2.0","id":34,"result":{}}
```

### `_ai.localix/git/uncommit`, `git/branch`, `git/init`, `git/fetch`, `git/pull`, `git/push`

`uncommit` undoes the last commit and leaves its changes staged (`no-commit` when there is none).
`branch` makes a local branch at the head and switches to it. `init` makes the folder a
repository. `fetch` fetches every remote, `pull` pulls the upstream (a merge it makes takes git's own
message), `push` pushes the branch to its remote and makes that its upstream; each is refused
as `no-remote` when there is nowhere to reach, and asks no question: a remote that wants a
password the person has not saved is refused as `failed` within two minutes. Each needs
`git.write` and answers `{}`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":35,"method":"_ai.localix/git/branch","params":{"root":"/home/ana/shop","branch":"feature"}}
{"jsonrpc":"2.0","id":35,"result":{}}
{"jsonrpc":"2.0","id":36,"method":"_ai.localix/git/push","params":{"root":"/home/ana/shop"}}
{"jsonrpc":"2.0","id":36,"error":{"code":-32011,"message":"no remote to push to","data":{"kind":"no-remote","message":"no remote to push to"}}}
```

### `_ai.localix/git/patch`, `git/show`, `git/repositories`

`patch` gives the changes under the folder as one unified diff, the work tree against the head
or with `staged` what is staged, and the untracked files by name (none with `staged`), as a chat
attaches them; with `base`, a branch local or remote-tracking, the head's commits since its merge
base with it instead (a branch as a chat attaches it; not with `staged`); 2 MiB at most, then
`truncated`. `log` with `base` pages only the head's commits that branch does not hold. A `base`
that names no commit is refused `unknown-branch`. `show` gives one commit, named by its hash or
the start of it (4 to 64 hex digits), as git shows it: its header, and its diff under the folder
alone, cut the same way. A commit that touched nothing there is its header, and a hash that is not a
commit's is refused as `failed`.
`repositories` lists the repositories under the folder by their folders (`""` the folder itself),
a few folders down and past hidden folders, `node_modules` and `target`: at most 32, then
`truncated`. A folder that is the person's home, or holds it, is looked at alone, as a file search
lists it (`files/search`): below a home lie the person's media and other apps' data, which the
system may guard with a question of its own. Each needs `files.read`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":37,"method":"_ai.localix/git/repositories","params":{"root":"/home/ana/work"}}
{"jsonrpc":"2.0","id":37,"result":{"repositories":["api","web"],"truncated":false}}
```

### `_ai.localix/usage/list`, `usage/refresh`, `usage/watch`, `usage/unwatch`

Each harness's plan usage, as the harness last said it: in the `_meta` of its updates and
answers, or in the answer of its own program asked over stdio, at the places its definition's
`limits` name ([harnesses](harnesses.md#limits-usage-from-the-harness)). A harness without `limits`
is `unavailable` with the reason `not-supported`. The daemon reads no credential, keychain, auth
file or provider endpoint. What a harness last said is kept in `daemon.db`, so after a restart it
is listed at once, with its age. `list`, `refresh` and `watch` answer what the daemon holds now,
with each figure's age (`checkedAt`, `ageMs`) and whether a window has reset since (`stale`). For
a harness whose program is asked, `refresh` asks it again, and `list` or `watch` ask it when its
figure is missing, past a reset or older than five minutes; one ask runs at a time, and the answer
reaches the watchers as `_ai.localix/usage/changed`. `watch` sends this connection
`_ai.localix/usage/changed` whenever a figure changes or goes stale, until it unwatches. Only the
harnesses the device may see are listed. Each needs `usage.read` but `unwatch`, which is free.

```jsonl acp-v2
{"jsonrpc":"2.0","id":32,"method":"_ai.localix/usage/list","params":{}}
{"jsonrpc":"2.0","id":32,"result":{"usage":[{"harness":"claude-acp","state":"ok","windows":[{"id":"five_hour","label":"5-hour","usedPercent":42,"resetsAt":"2026-11-29T15:00:00Z","seenAt":"2026-11-29T12:00:01Z"},{"id":"weekly","label":"Weekly","usedPercent":17.5}],"checkedAt":"2026-11-29T12:00:01Z","ageMs":5000,"stale":false},{"harness":"my-agent","state":"unavailable","reason":"not-supported","windows":[],"checkedAt":"2026-11-29T12:00:06Z","ageMs":0,"stale":false}]}}
{"jsonrpc":"2.0","id":33,"method":"_ai.localix/usage/watch","params":{}}
{"jsonrpc":"2.0","id":33,"result":{}}
{"jsonrpc":"2.0","id":34,"method":"_ai.localix/usage/refresh","params":{}}
{"jsonrpc":"2.0","id":34,"result":{"usage":[]}}
{"jsonrpc":"2.0","id":35,"method":"_ai.localix/usage/unwatch","params":{}}
{"jsonrpc":"2.0","id":35,"result":{}}
```

### `_ai.localix/machine/info`

The machine's system, release, kernel, processor, name, host name, processors and memory (bytes),
and the daemon's version, start and uptime. Free. `home` is the person's home folder, where a
client's folder picker starts; it is told only to a device that may read files there
(`files.read` on it), so a narrower device never learns the path.

```jsonl acp-v2
{"jsonrpc":"2.0","id":36,"method":"_ai.localix/machine/info","params":{}}
{"jsonrpc":"2.0","id":36,"result":{"os":"linux","osName":"Ubuntu 24.04.1 LTS","kernel":"6.8.0-48-generic","arch":"x64","name":"Build box","hostname":"build-box","cpus":4,"memory":17179869184,"daemon":{"version":"0.1.0","startedAt":"2026-11-29T09:00:00Z","uptimeSeconds":10800}}}
```

### `_ai.localix/sessions/since`

The changes to the session list after a cursor (from `session/list` or a
`_ai.localix/sessions/changed`), the last one per session, that this client may list. `reset`
says the changes are no longer kept or the cursor is of another daemon run: read `session/list`
again. `pending` names the harnesses still being read for the first time, absent when none is.
`ended` gives every turn that ended after the cursor in a session this client may list, oldest
first, each once (its `sessionId`, `turnId`, `at`, `stopReason` when known, `source` and
`confidence`, as `ai.localix/turn` says them), though `changes` gives only each session's last
state: a client away through two turns learns that both ended, and why. Absent when none did.
Needs `sessions.read`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":37,"method":"_ai.localix/sessions/since","params":{"cursor":"Lm2pQ7xR4vNa:12"}}
{"jsonrpc":"2.0","id":37,"result":{"changes":[{"op":"updated","sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","session":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","cwd":"/home/ana/shop","title":"list the files","updatedAt":"2026-11-29T12:00:02.400Z","_meta":{"ai.localix/harness":{"id":"claude-acp","name":"Claude Code"},"ai.localix/turn":{"state":"idle","since":"2026-11-29T12:00:02.400Z"}}},"cursor":"Lm2pQ7xR4vNa:15"}],"cursor":"Lm2pQ7xR4vNa:15"}}
{"jsonrpc":"2.0","id":38,"method":"_ai.localix/sessions/since","params":{"cursor":"ZZ0aYb1cXd2e:3"}}
{"jsonrpc":"2.0","id":38,"result":{"changes":[],"cursor":"Lm2pQ7xR4vNa:15","reset":true}}
```

### `_ai.localix/session/rename`

Gives a session the person's title. The daemon keeps it over any title the harness gives: the
list shows it (`_ai.localix/sessions/changed`, `updated`), the asker is answered, and every watcher
of the session is told it as a `session_info_update`, as it is told when the harness names the
session later. `-32002` for a session the daemon does not know. Needs `sessions.prompt`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":37,"method":"_ai.localix/session/rename","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","title":"Fix the checkout page"}}
{"jsonrpc":"2.0","id":37,"result":{}}
```

### `_ai.localix/session/app`

The program of this machine a session is at work in: an application whose window the person has the
agent beside, say. `app` is its `id` (what the system calls it: letters, digits, `.`, `_` and `-`, at
most 128), its `name` (one line of at most 64 characters) and, where the client has it, its `icon`, a
PNG in base64 of at most 24 KiB; `null` says the session is at work in none now. The daemon keeps it
with the session, tells the list (`updated`, the entry's `ai.localix/app`, without the picture)
and answers `{}`. It neither moves the session in the list nor changes `updatedAt`. Said again as it
stands, nobody is told. `-32002` for a session the daemon does not know. Needs `sessions.prompt`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":38,"method":"_ai.localix/session/app","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","app":{"id":"org.example.editor","name":"Editor","icon":"iVBORw0KGgo="}}}
{"jsonrpc":"2.0","id":38,"result":{}}
{"jsonrpc":"2.0","id":39,"method":"_ai.localix/session/app","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","app":null}}
{"jsonrpc":"2.0","id":39,"result":{}}
```

### `_ai.localix/apps/icon`

The picture kept of a program by its id, in base64, or `null` for one with none. The daemon keeps one
for each program, the last it was given, and 128 at most: past that, those no session is at work in go
first, the oldest before the newer. Needs `sessions.read`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":40,"method":"_ai.localix/apps/icon","params":{"id":"org.example.editor"}}
{"jsonrpc":"2.0","id":40,"result":{"icon":"iVBORw0KGgo="}}
```

### `_ai.localix/session/history`

A page of the history the daemon keeps of a session, older than `before` (a mark a tail or an
earlier page gave), oldest first, within `turns` and `bytes` as a tail takes them. Each update is
an ACP `SessionUpdate` as `session/update` carries it; a subagent's names its session in its
`_meta` (`ai.localix/session`), and the page begins with the `subagent_update` of a subagent it
holds something of that was announced earlier. A subagent's own `state_update` comes as a
`subagent_update` with that `state`, of the session that announced it, so every `state_update` here
is the chat's. `older` marks the page before this one;
`expired` says the history the mark was in is no longer kept: open the session again. Needs
`sessions.read`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":39,"method":"_ai.localix/session/history","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","before":"Kq3vX9mT2bLw.1.0","turns":5}}
{"jsonrpc":"2.0","id":39,"result":{"complete":true,"updates":[{"sessionUpdate":"user_message_chunk","messageId":"lxd1-m1","content":{"type":"text","text":"hello"},"_meta":{"ai.localix/place":{"turn":"1"}}}]}}
{"jsonrpc":"2.0","id":40,"method":"_ai.localix/session/history","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","before":"AAAAAAAAAAAA.9.0"}}
{"jsonrpc":"2.0","id":40,"result":{"complete":false,"expired":true,"updates":[]}}
```

### `_ai.localix/session/step`

One step of a session whole: every update the daemon keeps of the tool call `toolCallId` and of the
terminals it shows, oldest first, for a client that was given the step light. A part the daemon no
longer keeps is still marked `ai.localix/left`, and a step it does not have is answered with no
updates. Needs `sessions.read`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":41,"method":"_ai.localix/session/step","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","toolCallId":"toolu_01"}}
{"jsonrpc":"2.0","id":41,"result":{"updates":[{"sessionUpdate":"tool_call_update","toolCallId":"toolu_01","title":"Read shot.png","status":"completed","rawOutput":"the whole of it"}]}}
```

### `_ai.localix/queue/put`, `queue/get`, `queue/remove`, `queue/now`, `queue/resume`

A session's queue: the prompts a person sent while a turn ran. The daemon keeps it and sends its
first prompt to the agent when the turn ends, one at a time, whether or not a client is connected.
A client shows the queue it is told and asks for changes; it keeps none of its own. The queue is
always told whole: in the answer that opens the session (`ai.localix/queue`, absent when nothing
waits) and as [`_ai.localix/queue/changed`](#notifications-of-the-extension) after each change.
`session/prompt` is not queued: it goes to the agent at once, as ACP has it.

`put` adds a prompt at the end, under a `key` the client makes anew for each: a text of 1 to 200
characters, which is also the `idempotencyKey` the agent gets the prompt with. With no turn running
and nothing before it, it goes at once. With `instead`, it takes the place of the first of the
prompts named, and all of them go in the same step (an edit, a merge); when one of them no longer
waits, the call is refused `-32602` and nothing changes. With `"resume": true` the person goes on
with a session that was stopped: a queue that stands, or that will once the turn just stopped has
ended, goes on with this prompt first; no turn is stopped for it, and over a queue that does not
stand it is a put like any other. The answer's `state` says where the prompt stands, once
`daemon.db` has it:

| `state`   | What it means                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `waiting` | it waits for its turn                                                                                                                                              |
| `sending` | it is on its way to the agent, which has not taken it yet: it can be taken back no more                                                                            |
| `unsure`  | the daemon stopped, or the agent's process ended, while it was on its way: the agent may have it. It goes again only by a person's word (`resume`, or `now` of it) |
| `sent`    | the agent took it, and it is in the queue no more                                                                                                                  |
| `removed` | it was taken out, or another took its place, before it went                                                                                                        |

A key counts once. Put again, it adds nothing whatever became of its prompt, and the answer says
what did (`sent` and `removed` for a day, across restarts), so a client whose connection dropped
before the answer makes the same call again. A session's queue holds at most 32 prompts and 32 MiB,
and all of them together 256 MiB; past that a put is refused `-32602` with the reason in `data`. Of
the blocks' `_meta`, trace keys alone are kept: what a client writes there for itself is told to no
other.

`get` gives one prompt whole: the queue is told light, a text over 4 KiB cut to its beginning and a
picture's `data` empty, with the bytes left out in `left`. `remove` takes one out; `removed` says
whether this call did, so a client that takes a prompt back to edit fills its field only on `true`.
One on its way or sent stays, and `state` says so. `now` puts one first and lets the queue go on; a
turn that runs is stopped for it, and that stop does not hold the queue. `resume` lets a queue that
stands go on.

A queue stands (`held`) after a turn a person stopped (`cancelled`), after one that failed or a
prompt its agent did not take (`error`, with the agent's own `error` in the second case), and after
the daemon was started again (`restarted`). Nothing of it goes until `resume`, `now` or a put with
`resume`. A daemon that is told to end or to restart sends no more of a queue and keeps what is put
meanwhile; one whose program was replaced ends once no turn runs and no queue goes on, so an update
leaves no queue half sent. The queues are the `serve`'s that holds the folder: a daemon that serves
on its own (`acp --embedded`) shows none of them, and keeps its own only as long as it runs.

`stands` is a number that grows each time a person stops the session or something else makes the
queue stand, and never comes back, over a restart too. A client whose connection dropped before the
answer of a `now` or a `resume` makes the call again with the `stands` it was told last before the
person said it: when something made the queue stand since, another device's stop or an agent that
ended with the prompt, the call lets nothing go. Without `stands`, a call is a word said now.

Each call needs `sessions.prompt` in the session's folder and harness, and `now` also
`sessions.cancel` while a turn runs. The device a prompt came from is asked for `sessions.prompt`
again when its turn comes: one that may send it no more leaves the queue unsent, and the prompts of a
revoked device leave it at once (`queue.dropped` in the log). `-32002` for a session the daemon does
not know. A session deleted takes its queue with it.

```jsonl acp-v2
{"jsonrpc":"2.0","id":42,"method":"_ai.localix/queue/put","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","key":"5d0e9a43-1c7b-4f6e-8a21-9b3c2d4e5f61","prompt":[{"type":"text","text":"then run the tests"}]}}
{"jsonrpc":"2.0","id":42,"result":{"state":"waiting"}}
{"jsonrpc":"2.0","method":"_ai.localix/queue/changed","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","queue":{"prompts":[{"key":"5d0e9a43-1c7b-4f6e-8a21-9b3c2d4e5f61","prompt":[{"type":"text","text":"then run the tests"}],"at":1795953600000,"state":"waiting"}],"stands":1795953000000}}}
{"jsonrpc":"2.0","id":43,"method":"_ai.localix/queue/put","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","key":"0b8f6c1e-77d2-4c55-9a3e-2f1d6a9b7c10","prompt":[{"type":"text","text":"then run the fast tests"}],"instead":["5d0e9a43-1c7b-4f6e-8a21-9b3c2d4e5f61"]}}
{"jsonrpc":"2.0","id":43,"result":{"state":"waiting"}}
{"jsonrpc":"2.0","id":44,"method":"_ai.localix/queue/get","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","key":"0b8f6c1e-77d2-4c55-9a3e-2f1d6a9b7c10"}}
{"jsonrpc":"2.0","id":44,"result":{"prompt":[{"type":"text","text":"then run the fast tests"}],"state":"waiting"}}
{"jsonrpc":"2.0","id":45,"method":"_ai.localix/queue/now","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","key":"0b8f6c1e-77d2-4c55-9a3e-2f1d6a9b7c10"}}
{"jsonrpc":"2.0","id":45,"result":{"state":"waiting"}}
{"jsonrpc":"2.0","id":46,"method":"_ai.localix/queue/remove","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","key":"0b8f6c1e-77d2-4c55-9a3e-2f1d6a9b7c10"}}
{"jsonrpc":"2.0","id":46,"result":{"removed":false,"state":"sending"}}
{"jsonrpc":"2.0","id":47,"method":"_ai.localix/queue/resume","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","stands":1795953000001}}
{"jsonrpc":"2.0","id":47,"result":{}}
```

### `_ai.localix/devices/invite`

Holds a one-time invite for one more browser, by the nameplate and pre-shared key of a pairing
code the caller made ([link.md](link.md#pairing-codes)). The browser that pairs with it within ten
minutes becomes a device of `profile` (`chat` unless named), called `name` or what it calls
itself. The invite lives in the running daemon's memory and is taken by the first pairing that
names its nameplate, whether that pairing succeeds or not. It ends with its giver: a caller revoked,
or denied `devices.manage`, before the pairing leaves no invite. Answers when the invite runs out.
Needs `devices.manage`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":42,"method":"_ai.localix/devices/invite","params":{"nameplate":"0121137c3eb14b8d52a51d92c8b59e12","psk":"cc5515534fa912e1cd5be139f7f71fb1ae470c6daac4d3996a78762d1e51a960","profile":"chat","name":"Tablet"}}
{"jsonrpc":"2.0","id":42,"result":{"until":"2026-11-29T12:10:00Z"}}
```

### `_ai.localix/devices/list`

This machine's devices and the profiles an invite may name (built-in ones first): `local`, those
`access.toml` lists, then every device of the account's trust log it does not. Each row has its
`profile` (`null` for a device of the account with no role here, `revoked` for one its owner
revoked here), its `shell` (`ask`, `allow` or `deny`), the `folders` and `harnesses` its role
counts in (absent: every one), `manages` when it may manage devices, and `here` on the caller's
own. A client of protocol 5 is not sent a row with no role. A device that manages devices sees
every row; any other sees its own alone. Free.

```jsonl acp-v2
{"jsonrpc":"2.0","id":43,"method":"_ai.localix/devices/list","params":{}}
{"jsonrpc":"2.0","id":43,"result":{"devices":[{"id":"local","name":"This machine","profile":"owner","shell":"allow","manages":true,"here":true},{"id":"web-3fa2c9d1","name":"Phone","profile":"chat","shell":"ask","fingerprint":"4CYE-TXT4-4F3T-FY8J","created":"2026-11-28T09:14:03Z","lastSeen":"2026-11-29T11:59:40Z"},{"id":"4c769ca19f77fc7b0d96762d31be401f","name":"Chrome on Mac","profile":null,"shell":"deny"}],"profiles":["owner","full","work","chat","approver","viewer","reviewer"]}}
```

### `_ai.localix/devices/revoke`

Revokes a device as `localixd devices revoke` does: its tokens or key and its grant go, and its
live connections close (a link stream with `4403 revoked`). A device of the account's trust log
stays revoked on this machine: its row reads `"profile":"revoked"` and it gets nothing until the
machine's owner gives it a profile again ([devices.md](devices.md#commands)). `local` cannot be
revoked, nor the last device but `local` that manages devices, nor a device that is not a row of
`devices/list`. Needs `devices.manage`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":44,"method":"_ai.localix/devices/revoke","params":{"device":"web-3fa2c9d1"}}
{"jsonrpc":"2.0","id":44,"result":{}}
```

### `_ai.localix/devices/set`

Changes one device's grant on this machine, as `localixd devices set` does on it: its `profile`
(which gives a device of the account with no role, or a revoked one, its role), its `shell`
(`ask`, `allow` or `deny`), its `folders` (absolute, or under `~`), its `harnesses` and its
`name`; what is absent stays, and `folders: null` or `harnesses: null` puts it back on every one.
A device with no role takes a `profile` before anything else; `viewer` denies the shell. A device
never sets its own `shell` to `allow`: another manager, or `local`, does. The
change holds on the device's open connections before the answer: a call it may no longer make
is refused, a terminal it may no longer reach stops showing to it, a shell it opened and is now
refused closes, and its connections hear
`_ai.localix/access/changed`. Refused `-32602`: `local` (its own machine changes it); a profile
`access.toml` cannot grant; the last device but `local` that manages devices changed out of it;
the caller's own device changed out of managing devices without `self: true`; a caller revoked, or
lowered out of managing devices, since it asked. Needs
`devices.manage`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":45,"method":"_ai.localix/devices/set","params":{"device":"4c769ca19f77fc7b0d96762d31be401f","profile":"work","shell":"ask","folders":["~/code"]}}
{"jsonrpc":"2.0","id":45,"result":{}}
```

Every change to this machine's devices or their grants (a file edited, a pairing, a revoke, a
role given) is told to the connections that manage devices as `_ai.localix/devices/changed`, so a
list on screen reads `devices/list` again:

```jsonl acp-v2
{"jsonrpc":"2.0","method":"_ai.localix/devices/changed","params":{}}
```

A daemon that takes roles this way says so in `initialize` to a client of protocol 6 or later:
`ai.localix/daemon` holds `"devices":{"roles":true}`.

### `_ai.localix/auth/status`, `auth/begin`, `auth/cancel`, `auth/signOut`

The machine's sign-in to a Localix Account, which the daemon alone holds
([account.md](account.md)). `status` answers where it stands, the same snapshot every
`_ai.localix/auth/changed` carries: `state` is `signedOut`, `signingIn` (with `attempt`),
`signedIn` (with `account`: the issuer, `subject`, and the `email`, `emailVerified` and `name`
the issuer gave) or `needsLogin` (with `account` and `reason`, `refreshRefused` or
`issuerChanged`); `ended` is the last attempt that ended without a sign-in and why (`cancelled`,
`replaced`, `expired`, `denied`, `failed`), until another begins; `problem` is what the person
should know is wrong (the account could not be kept on disk, or its profile read); while the
relay is on, `remote` says whether remote access is on (`on`, `off`) and `link` what the link
to the relay is doing (`connected`, `connecting`, `offline`, or `accountUnsupported`: up, but
behind a relay that never says whose a stream is, so a machine that admits by account lets nobody
in by account, [link.md](link.md#whose-a-stream-is)), told again when either changes
([link.md](link.md#remote-access)); a value a client does not know reads as off and offline. Free; the
`attempt` (its `url` and `userCode`) is answered and told only to a device allowed
`account.manage`, since whoever opens it signs the machine in: any other device reads
`signingIn` with no `attempt`.

`begin` starts an attempt, `how` being `browser` (on this machine, through a loopback port) or
`code` (a code typed at `url` on any device), and answers what the person opens. A second `begin`
of the same `how` while one waits answers the same attempt; one of the other ends it as
`replaced`. A machine already signed in is refused `-32600`. The attempt's end is told by
`auth/changed`. `cancel` ends a waiting attempt (an unknown `attemptId` is `-32602`). `signOut`
forgets the sign-in and asks the issuer to revoke it; `revoked` is false, with `message`, when the
issuer could not be told. `begin`, `cancel` and `signOut` need `account.manage`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":45,"method":"_ai.localix/auth/status","params":{}}
{"jsonrpc":"2.0","id":45,"result":{"state":"signedOut"}}
{"jsonrpc":"2.0","id":46,"method":"_ai.localix/auth/begin","params":{"how":"code"}}
{"jsonrpc":"2.0","id":46,"result":{"attemptId":"5f0c1e9a2b7d4c3e8a6f1d2b9c0e7a4f","url":"https://id.localix.ai/device?user_code=WDJB-MJHT","userCode":"WDJB-MJHT","expiresAt":"2026-12-10T12:10:00Z"}}
{"jsonrpc":"2.0","id":47,"method":"_ai.localix/auth/signOut","params":{}}
{"jsonrpc":"2.0","id":47,"result":{"revoked":true}}
```

A daemon that is not the folder's `serve` (`acp --embedded`) keeps no sign-in: each of the four
is `-32603` with the reason `this daemon keeps no sign-in: run localixd serve`.

### `_ai.localix/remote/set`

Turns this machine's remote access on (`{"on": true}`) or off ([link.md](link.md#remote-access)):
on, the machine links to the relay while it is signed in; off, it tells the relay, then closes
the link, and everything on the machine works as before. The answer is empty; the change comes as
`_ai.localix/auth/changed` with `remote` and `link`. Only a client on this machine may, `local` on the
socket or a loopback address or the embedded bridge: any other is refused `-32003` with the reason
`not-here`, whatever its grant (turning it off from afar would end its own way in), and it needs
`account.manage`. With the relay off it is `-32600`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":49,"method":"_ai.localix/remote/set","params":{"on":true}}
{"jsonrpc":"2.0","id":49,"result":{}}
```

### `_ai.localix/machines/list`

The account's other machines that hold a link now (by the log, only the devices of the account's
trust log as this machine holds it; [link.md](link.md#connecting-to-a-machine)), this one left out, in the
relay's order: each one's `device` id, `name`, `hostname`, `version` and `since` (when the relay
said). Read with the account's own token, so it needs `account.manage`; from then on `localixd acp
--machine <device>` reaches one.

```jsonl acp-v2
{"jsonrpc":"2.0","id":48,"method":"_ai.localix/machines/list","params":{}}
{"jsonrpc":"2.0","id":48,"result":{"machines":[{"device":"34750f98bd59fcfc946da45aaabe933b","name":"ana-laptop","hostname":"ana-laptop.local","version":"0.9.0","since":"2026-12-10T09:30:00Z"}]}}
```

What the person puts right is `-32600` with the reason: the machine is not signed in, or the relay
refused the account's token. An embedded daemon answers `-32603` as it does the sign-in's.

### `_ai.localix/screens/list`, `screens/start`, `screens/stop`, `screens/remove`, `screens/install`, `screens/create`, `screens/setup`, `screens/mend`, `screens/open`

The devices with a screen on this machine: virtual machines, emulators and simulators, run by a program
of the machine, `twin`: the person's own (on the daemon's `PATH`, or where its installer puts it) when it
is as new as the release this daemon pins, else that release in the daemon's folder. (The person's own
devices, paired with this machine, are `_ai.localix/devices/*`.) They need `terminals.shell`: from a
shell a device could run the program itself.

- `list` answers `devices`, each with its `id`, `name`, `os` (`ios`, `android`, `macos`, `linux`),
  `state` (`running`, `stopped`, or `starting` for one a client asked to start) and the `image` it was
  made from where that is known; and `twin`: `here`; `missing` or `old` (the person's own is too old), with the `size` in bytes of what `install` downloads; `coming`, with `received` and `size`; or
  `unavailable`, on a machine twin does not run on. Read from the program at each call. `setups` has, for
  each system a device can be made with, what it needs on this machine: `ready` when a device can be made
  with nothing more to bring; else its `steps` in order, each `waiting`, `running`, `done`, `person` (it
  waits for what only a person can do, and `act` takes them there) or `failed`, with the bytes that came
  and their size; the `download` still to come in all; and the `licenses` a person accepts by asking for
  it. `problems` is what is wrong with the devices there are, each with the `fix` that mends it. Both are
  left out where the program is an older one that does not say.
- `start` answers once the device's screen can be opened, which is a minute or two for an emulator
  started from nothing. Asked again meanwhile, it waits for the same start.
- `stop` answers once the device is down, suspended where it can be.
- `remove` deletes the device with all that is in it, stopped first where it runs, and answers once it
  is gone. The person was asked by the client.
- `install` downloads the pinned release into the daemon's own folder, held to its SHA-256, and answers
  once it is there. Nothing is downloaded before a client asks. Its bytes are told as they come, at most
  four times a second.
- `create` makes a device of the `os` asked for (`ios`, `android` or `linux`) and answers its `id` once
  it is made, its start already under way; who wants to hear how that ends asks `start` for it. Its name
  is its kind, with a number where that is taken: `iphone`, `iphone-2`, `android`, `linux`. Asked again
  while one of that system is being made, it is the same one. What the system needs is brought by `setup`
  first, whose steps are told; a `create` before it is refused in the program's words, or brings the
  system itself with nothing said of it.
- `setup` brings what a system needs, once the person approved it, and answers once it is all here. A
  client shows `download` and `licenses` first and says `acceptLicenses` when they were accepted: without
  it a system that has any is refused. Its steps are told by `screens/changed` with `running` true, the
  bytes at most four times a second. Asked again meanwhile, it waits for the same one. One that failed is
  answered with why, and `setups` keeps the step that failed until it is asked for again or is not
  needed. What came is kept, and the next one goes on from there.
- `mend` takes the `id` of a problem whose `fix` is `restart`: its device is stopped and started again,
  and what was not saved in it is lost, so the client asks the person first. Until it is up it is
  `starting` to every client, as by `start`, with that problem gone. A `setup` is mended by
  `setup`, and an `update` by a newer daemon. An `id` `problems` did not hold is `-32600`.
- `open` answers `url`, where a client on this machine sees and touches the screen: a WebSocket of the
  loopback, at a port opened for this one view, under a name nobody can guess, taken once within ten
  seconds under the subprotocol `localix-screen.v1`. Its binary frames are the bytes of a `screen`
  channel ([channels.md](channels.md#screens)), both ways, cut anywhere. The connection's end ends the
  view; it closes `1000` when the screen ended and `4502`, with why, when it showed nothing. A device
  that came another way, the owner's token on another machine included, opens a `screen` channel instead
  and is refused `-32003` with `not-here`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":61,"method":"_ai.localix/screens/list","params":{}}
{"jsonrpc":"2.0","id":61,"result":{"devices":[{"id":"phone","name":"phone","os":"ios","state":"running"},{"id":"desk","name":"desk","os":"linux","state":"stopped","image":"ubuntu"}],"twin":"here"}}
{"jsonrpc":"2.0","id":62,"method":"_ai.localix/screens/open","params":{"id":"phone"}}
{"jsonrpc":"2.0","id":62,"result":{"url":"ws://127.0.0.1:53211/0f3c"}}
{"jsonrpc":"2.0","id":63,"method":"_ai.localix/screens/create","params":{"os":"ios"}}
{"jsonrpc":"2.0","id":63,"result":{"id":"iphone"}}
```

What the program refuses is `-32600` with its own words as the reason; a daemon that runs no devices
(`acp --embedded`) answers `-32603`. Each start and stop is told as
`_ai.localix/screens/changed` ([below](#notifications-of-the-extension)).

### `_ai.localix/voice/read`, `voice/add`, `voice/remove`, `voice/languages`, `voice/start`, `voice/finish`, `voice/cancel`, `voice/speech`, `voice/say`

Speaking in place of typing. The daemon itself turns the sound into words, with packs of languages
downloaded when a client adds one, and nothing before. No sound and no word leaves the machine, is
written to a file or to the log.

- `read` answers where speaking stands, and tells the connection each change of it from then on
  (`voice/changed`, [below](#notifications-of-the-extension)): `engine`, the files every pack
  needs, and each of `packs`, each `absent`, `coming` (`got` of `size` bytes), `ready` or
  `failed` with `why`: `offline`, `damaged` (what came is not what was pinned, or a file here
  is not as it was installed any more: asked for again, what is missing is downloaded), `space`, `unsupported`
  (this daemon was built without hearing) or `broken`. `packs` has every pack there is, with its
  languages and its `size` to download. `languages` are the codes the person speaks, always of packs
  that are ready, and none while `engine` is not, for nothing is heard without it: those chosen are told
  again once it is; `microphone` is whether this machine can record a voice itself, found as the
  daemon starts: a Mac with a microphone. Free.
- `add` brings a pack, and the files every pack needs where they are not here, and answers at once; `languages`, at least
  one of the pack's, are turned on when it is ready. Asked for again after a failure, it is brought
  again. Where `engine` is `unsupported` nothing is brought.
- `remove` stops a pack's download, or deletes the pack, and turns off the languages no other pack has.
- `languages` sets which languages are spoken, in order, each of a ready pack and at least one: a
  voice's language is told among these alone. It needs `sessions.prompt`; `add` and `remove` need
  `daemon.update`, as installing an agent does.
- `start` begins a voice and answers its id. `source` is `client`, whose sound the client sends as
  `voice/audio`, or `machine`: this machine's own microphone, for a client on the machine alone: the
  device `local` on its socket or a loopback address. Any other is refused `-32003` with `not-here`, one
  that has the owner's token on another machine too. At its first use macOS asks the person, who has 30
  seconds to answer before the voice ends `microphone-refused`. `phrases`, at most 64 of 64 characters, are names likely
  to be said. It needs `sessions.prompt`: who may not write to an agent may not speak to one.
- `finish` ends a voice and answers its final words, `text`, and the `language` they were taken for,
  `null` where it could not be told; the client puts them where the person was typing. A word that was
  heard and then taken back is not among them.
- `speech` brings what the machine speaks with (`on`), one download of some 400 MB, or deletes it, and
  answers at once. While a pack is on its way it waits for that, so the first word can be spoken soonest. The machine makes it small as it comes and keeps some 70 MB. Where it stands is `speech` of the state, with
  its `size` to download and the `languages` it speaks well; a daemon built without
  speaking has none, and brings nothing. It needs `daemon.update`.
- `hears` of the state, and `model` of its `speech`, say what the packs and the voice are: a `name`, their `maker`, the
  `license` and the `page` they are given out at. Every file is downloaded from that page, at a revision and a digest this build
  has pinned; localixd gives out none of them.
- `say` has the machine say a `text` of at most 2000 characters, in plain words, by the `speaker` `female`
  or `male`, in a `language`, and answers its id. The sound is worked out on the machine and told as
  `voice/spoke`, a sentence at a time and faster than it lasts: the client plays the pieces one after
  another. `voice/spoken` is the last of it. A connection is said one text at a time, a new one in place of the
  one before. It needs `sessions.prompt`, and is `-32600` while `speech` is not `ready`. A text that is said as `speech` is
  switched off ends with `why` `broken`.
- `cancel` forgets a voice, or says a text no further; one that is over already is no error. `finish` and `cancel` are free: only
  the connection that began a voice can name it.

```jsonl acp-v2
{"jsonrpc":"2.0","id":71,"method":"_ai.localix/voice/read","params":{}}
{"jsonrpc":"2.0","id":71,"result":{"engine":{"at":"ready"},"packs":[{"id":"en-ru-uk","languages":[{"code":"en","name":"English"},{"code":"ru","name":"Russian"},{"code":"uk","name":"Ukrainian"}],"size":33400935,"state":{"at":"ready"}},{"id":"fr-de","languages":[{"code":"fr","name":"French"},{"code":"de","name":"German"}],"size":32274593,"state":{"at":"absent"}}],"languages":["en"],"microphone":true}}
{"jsonrpc":"2.0","id":72,"method":"_ai.localix/voice/start","params":{"source":"client","phrases":["localixd"]}}
{"jsonrpc":"2.0","id":72,"result":{"voice":"v-0f3c5a7e9b1d2c4f"}}
{"jsonrpc":"2.0","method":"_ai.localix/voice/audio","params":{"voice":"v-0f3c5a7e9b1d2c4f","data":"AAD//wEA"}}
{"jsonrpc":"2.0","method":"_ai.localix/voice/heard","params":{"voice":"v-0f3c5a7e9b1d2c4f","settled":"open the","open":"door","level":0.4,"language":"en"}}
{"jsonrpc":"2.0","id":73,"method":"_ai.localix/voice/finish","params":{"voice":"v-0f3c5a7e9b1d2c4f"}}
{"jsonrpc":"2.0","id":73,"result":{"text":"Open the door.","language":"en"}}
```

`_ai.localix/voice/audio` is the one notification of the extension a client sends: `data` is base64 of
mono 16-bit little-endian samples at 16 kHz, whole samples and at most 32 KiB of them, best every
100 ms. Sound of a voice that is over, and what is no whole samples, is passed by.

A voice belongs to its connection and ends with it. A connection has one at a time and the machine
four; a `start` past either, or while no language is ready, is `-32600` with the reason, as is a
`finish` of a voice that is over. A voice is ten minutes long at most, and its
final words come within 30 seconds of `finish` or it ends `broken`. The models are read into memory by
the first voice and let go 60 seconds after the last. A daemon that serves on its own
(`acp --embedded`) hears no voice: its `engine` is `failed`, `unsupported`.

### `_ai.localix/trust/*`

The account's trust log as this machine holds it ([trust.md](trust.md)): `state` reads it, free
to every device; the rest need `devices.manage`. A machine that admits by account
([trust.md](trust.md#by-account)) answers every call but `state` `-32600`, saying that it lets in
every device of its account and that `[relay] admission = "log"` asks for approvals. Each call that changes the log answers its new
state, the same every `_ai.localix/trust/changed` carries ([below](#notifications-of-the-extension)).

- `state`: `standing` is `unknown` (signed out, or no log read yet; with `problem` when the
  relay's log could not be read, until a read succeeds), `member`, `outside` (the
  account has a log this machine is not in), `joining` (with `joining`: its request, and the
  `code` to type once a device of the log answered), `conflict` or `split` (with `problem`, until
  `trust/reset`); `device` is this machine's id; `logId`, `seq`, `head` and `fingerprint` say
  where the log stands; `devices` and the `enrollKeys` not used yet list what it holds. After
  this machine's request ended `limited`, `joinRetryAt` says when the relay takes one again, until
  that moment or another request.
- `requests`: the devices asking to join, each with its `rid`, `device`, `name`, `platform` and
  `ready`, whether its code can be typed yet. `approve` takes the six digits the new device shows
  (`rid` when more than one is ready), adds it, and answers the `device` that joined once the
  relay took the entry; a code that matches no request is `-32600`, and so is any code while the
  log stands in `conflict` or `split`. With `grant` (a `profile`,
  and `folders` and `harnesses` to narrow it), the new device's role on this machine is written
  in the same act; without it the device joins with no role here. A role that could not be
  written is said in `grantError`: the device joined all the same, with no role here. `deny`
  ends one by its `rid`.
- `remove` and `rename` name a device of the log; `remove` names an enrolment key not used too.
  Removing a device cancels every enrolment key not used yet with it. When one could not be
  cancelled, or the device joined again meanwhile, the call is refused (`-32600`) saying so: the
  device's own removal was written.
- `enrollKey` writes a key a machine with no screen joins with once, `label` what it is for,
  `ttlSeconds` how long it may be used (an hour unless said, a day at most), and answers the key,
  `lxe_…`, shown this once. The key names the entry that added it, so a machine joins with it only
  the log it was made in.
- `join` asks again to join (with `enrollKey`, joins with it at once: `-32602` for a text that is no
  key or a key of an older localixd, which names no log, `-32600` when the relay shows another log
  than the key's, a `conflict` from then on, or when the relay's log cannot be read). Signed out it
  is refused (`-32600`), and whether it came with a key is kept for the next sign-in: with one, the
  machine does not ask to join by itself then, without one it does. `reset`
  forgets the log kept here and reads the relay's again.

```jsonl acp-v2
{"jsonrpc":"2.0","id":49,"method":"_ai.localix/trust/state","params":{}}
{"jsonrpc":"2.0","id":49,"result":{"standing":"member","device":"34750f98bd59fcfc946da45aaabe933b","logId":"0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a","seq":2,"head":"8e1af80c9c01ed93f6649ff46b44ba37094ed4929c1595d241ade9b8d98d6c70","fingerprint":"4CYE-TXT4-4F3T-FY8J","devices":[{"device":"34750f98bd59fcfc946da45aaabe933b","name":"mac","platform":"macos","added":1,"this":true},{"device":"9c1d3f6a0e2b48d7a5c4b3e2f1a0d9c8","name":"vps","platform":"linux","added":2,"this":false}],"enrollKeys":[]}}
{"jsonrpc":"2.0","id":50,"method":"_ai.localix/trust/requests","params":{}}
{"jsonrpc":"2.0","id":50,"result":{"requests":[{"rid":"CwsLCwsLCwsLCwsLCwsLCw","device":"6d2b8e4f1a3c5d7e9f0a1b2c3d4e5f60","name":"box","platform":"linux","ready":true}]}}
{"jsonrpc":"2.0","id":53,"method":"_ai.localix/trust/approve","params":{"code":"482913","rid":"CwsLCwsLCwsLCwsLCwsLCw","grant":{"profile":"work","folders":["~/code"]}}}
{"jsonrpc":"2.0","id":53,"result":{"device":"6d2b8e4f1a3c5d7e9f0a1b2c3d4e5f60"}}
{"jsonrpc":"2.0","id":51,"method":"_ai.localix/trust/deny","params":{"rid":"CwsLCwsLCwsLCwsLCwsLCw"}}
{"jsonrpc":"2.0","id":51,"result":{}}
{"jsonrpc":"2.0","id":52,"method":"_ai.localix/trust/enrollKey","params":{"label":"ci","ttlSeconds":3600}}
{"jsonrpc":"2.0","id":52,"result":{"device":"5e8a1c3b7d9f2e4a6c8b0d1f3a5c7e9b","key":"lxe_AwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwM-WqYfTefirvuj3x8Oo-4q59_s3LmOL5ys7y2AcrZ3_Q","expiresAt":"2026-12-10T13:00:00Z"}}
```

A device id or request id that does not read as one is `-32602`. What the person puts right is
`-32600` with the reason: the machine is not signed in or not in the log, the log is stopped by a
conflict, no request matches, the log holds no such device, or the relay refused the entry, in its
words (`last_device`, `key_consumed`, `expired`…). An embedded daemon answers every one `-32603`
as it does the sign-in's.

### `_ai.localix/terminals/*`

`open`, `list`, `follow`, `unfollow`, `attach`, `detach`, `input`, `resize`, `scroll`, `scrollTo`,
`select`, `copy`, `find`, `linkAt`, `text`, `snapshot`, `wait`, `clear`, `ofProcess` and `close`: programs the daemon
runs in a pseudo-terminal of their own, which any device that may reach one attaches to. The daemon
keeps each one's screen: what it shows comes as `_ai.localix/terminals/frame` (the whole screen,
then the rows that change) and its end as `_ai.localix/terminals/exited`, to the connections
attached, and so is what its program says beyond its screen: `terminals/title`, `folder`, `bell`,
`notice`, `status` and `step` (a shell's prompt and each command's start and end), the process
in front of it (`foreground`, read from the system), a line it reads unseen (`secret`, read from
the system too), and
`clipboard` to the one view that has the keyboard; `input` takes key events, text, pastes, the mouse, the wheel and focus, which the
daemon encodes as the program asked, and a frame follows it at once. Each connection attached
has its own view: its place in the history (`scroll`, `scrollTo`), its selection (`select`,
`copy`) and its find (`find`), and asks what a cell it is shown links to (`linkAt`). A client reads one without attaching: its
text (`text`), its whole screen as a frame (`snapshot`), and a wait for a text, a prompt, a
command's end, the program's end, or for it to settle (`wait`). `clear` empties a terminal's
history; `ofProcess` finds the terminal a process runs in, among those the device may reach.
`follow` makes a connection hear what every terminal it may reach says beyond its screen (`title`,
`folder`, `bell`, `notice`, `status`, `step`, `foreground` and `exited`), attached to none and never
a frame, as a window's list of terminals and its notices need; `unfollow` stops it. A
`commandEnded` step says how long the command ran (`ranMs`).
`open` needs its source's capability (`sessions.start`, `agents.login` or
`terminals.shell`); a call on an open terminal is decided against that same need, read anew each
time. The device that opened it passes where its grant asks too, and is refused as any other once
its grant denies: a shell or a sign-in then closes, and an agent's program goes on for the devices
that may reach it. `list`, `follow`, `unfollow`, `detach` and `ofProcess` are free. All of it is in
[terminals.md](terminals.md).

### `_ai.localix/models/favorites` and `models/favorite`

The models the person starred: one list for the machine, kept in `daemon.db` (it survives a
restart), so every client of the daemon shows the same favourites. A value is a model option's
`value` as the picker offers it, 1 to 256 characters, kept as given and never read by the daemon.
`favorites` answers the values in the order they were starred. `favorite` stars `value` (`on`:
true) or takes its star away (`on`: false) and answers the list after the call; a new star goes
last. Starring a starred model, or unstarring one that is not starred, changes nothing: it is
answered with the list, written nowhere and told to no one. The list holds at most 200 models,
and a star past that is refused with `-32602` and its reason in `data`: the daemon never drops a
star the person made. A change is kept by the store before it is answered; then every client that
advertised the extension is sent `_ai.localix/models/favorites_changed` with the whole list, the
one that made the change too. Both methods are free: every device the daemon accepts reads and
changes the one list.

```jsonl acp-v2
{"jsonrpc":"2.0","id":45,"method":"_ai.localix/models/favorites","params":{}}
{"jsonrpc":"2.0","id":45,"result":{"favorites":["claude-sonnet-4-5"]}}
{"jsonrpc":"2.0","id":46,"method":"_ai.localix/models/favorite","params":{"value":"gpt-5","on":true}}
{"jsonrpc":"2.0","id":46,"result":{"favorites":["claude-sonnet-4-5","gpt-5"]}}
{"jsonrpc":"2.0","id":47,"method":"_ai.localix/models/favorite","params":{"value":"claude-sonnet-4-5","on":false}}
{"jsonrpc":"2.0","id":47,"result":{"favorites":["gpt-5"]}}
```

### `_ai.localix/prefs/get` and `prefs/set`

The person's settings: one map of keys to JSON values for the machine, kept in `daemon.db` (it
survives a restart), so every client of the daemon reads the same settings and hears when another
changes one. The daemon stores keys and never reads a value: each client owns the schema of the
keys it uses. A key every client shares is plain (`chat.enter-sends`); a key of one product has
the product's name as its first segment (`desktop.theme`, `vscode.location`). A key is segments
of `a-z`, `0-9` and `-`, each starting with a letter, joined by dots
(`^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$`), at most 64 bytes.

`get` answers every key with its value (`prefs`). `set` gives `key` the JSON `value`, or takes
the key away when `value` is `null`, and answers the whole map after the call. Setting a key to
the value it has, or removing one that is not there, changes nothing: it is answered with the
map, written nowhere and told to no one. The map holds at most 256 keys and a value at most
16 KiB of JSON (as compact text); a key the contract does not take, a value past its bound or a
new key past the map's is refused with `-32602` and its reason in `data`, and nothing is kept:
the daemon never drops a setting to make room. A change is kept by the store before it is
answered; then every client that advertised the extension is sent `_ai.localix/prefs/changed`
with the whole map, the one that made the change too. Both methods are free: every device the
daemon accepts reads and changes the one map, but for one key. `chat.modes` holds the mode a new
chat starts in, by harness, and every client applies it to its own new chats, so to set or remove
it a device needs `sessions.configure` (`allow`; its folders and harnesses are not looked at, as
the map has none); any other is refused `-32003`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":48,"method":"_ai.localix/prefs/get","params":{}}
{"jsonrpc":"2.0","id":48,"result":{"prefs":{"chat.enter-sends":true}}}
{"jsonrpc":"2.0","id":49,"method":"_ai.localix/prefs/set","params":{"key":"desktop.theme","value":"dark"}}
{"jsonrpc":"2.0","id":49,"result":{"prefs":{"chat.enter-sends":true,"desktop.theme":"dark"}}}
{"jsonrpc":"2.0","id":50,"method":"_ai.localix/prefs/set","params":{"key":"chat.enter-sends","value":null}}
{"jsonrpc":"2.0","id":50,"result":{"prefs":{"desktop.theme":"dark"}}}
```

### `_ai.localix/work/list`, `work/get`, `work/create`, `work/update`, `work/delete`, `work/since`, `work/export`, `work/limit`

The person's work: tasks kept in `daemon.db` for every client of the machine, so a task made on
one device is there on another, with or without a chat. A task belongs to a project, which has
an id of its own (`projectId`, made with its first task and kept while the daemon runs on that
file) apart from the recent list of `projects/*`: forgetting a folder there leaves its tasks.
A task has an id (`workId`), its project's root, a title (1 to 200 characters, one line), a
`revision` (1 when made, one more at every change), when it was made and last changed, when it
was archived if it is, and at most one chat (`sessionId`: one chat is one task's at most).

`list` names a project by `projectId` or a folder by `root` (one of the two; a folder resolves
to its project's root as `projects/open` does) and answers one page of its tasks, the last
changed first, at most 100, with `nextPage` while more follow (sent back as `page`);
`archived: true` lists the archived ones instead. A folder with no task yet answers an empty
page and no `projectId`. `get` answers one task by `workId`. Every list carries `cursor`, the
work's changes as it was read, apart from the page mark.

A client keeps the first page's `cursor`, and after the last page, or when it comes back after
being away, asks `since` with it: the answer is each task changed after the cursor that its
device may read now, once, as it is now, the least recently changed first, and the `cursor` to
ask with next; and `deleted`, each task deleted after the cursor in a project the device may
read (its `workId`, `projectId`, `root` and the `revision` it went at), to forget. Each
`work/changed` and `work/deleted` carries the cursor it moves the work to, so a client that heard
a change asks from there. `since` answers `reset: true` and no task when the cursor is of
another daemon run (the daemon restarted), ahead of this one, older than the last 1000 changes
kept, or from before the grants changed: the client forgets every task it holds and reads the
lists again. So a device whose grant narrowed is never left holding a task it may no longer
read, and is given none of it after. The changes are kept in memory only.

`create` makes a task in the project of `root` and `update` renames it (`title`), archives it
(`archived: true`), restores it (`archived: false`), gives it a chat (`sessionId`, by the same
rules as a create's) or takes its chat off (`detachChat: true`, the chat left as it is; not with
`sessionId`), or adds and takes off its links (`addResources`, `removeResources`) at the
`revision` the client read. `delete` deletes it at that revision: the task is
gone from the store, its chat stays a session and is free for another task, and the answer is
the task gone (`deleted`), told to the clients that may read the project as `work/deleted`. Each
carries an `operationId` the client makes (1 to 64 of `A-Z a-z 0-9 _ -`): the same operation
sent again by the same device within a day is answered as the first time, never done twice, and
one sent with other params is refused with `-32602`. A device's receipts are its last 256 changes
at most: past that, the oldest receipt goes before its day is out, and an operation sent again
after it went is done anew. A client that lost an answer reads the work again (`since`) before it
sends the change again. A change at another revision is refused with
`-32013` and the task as it is now in `data` (`WorkConflict`); a change that changes nothing is
answered with the task, written nowhere and told to no one. A project holds at most 1000 tasks
and the daemon at most 1000 projects with tasks; past them a create is refused with `-32602`.
A change is kept by the store, with its receipt, before it is answered; then every client that
advertised the extension and may read the project is sent `_ai.localix/work/changed` with the
task and its cursor, the one that made the change too. No one reads or hears a change before the
store kept it. The work's changes are written one at a time; the others wait their turn (at
most 64, past which a change is answered `-32603` to be sent again), so two changes of one task
sent at once meet each other as kept: the second at the same revision is refused with `-32013`.
A store that fails answers `-32603` and keeps nothing, its receipt included. A device whose
grant narrows while its change is written is answered `-32003`, not with the task.

Every client shows one board, the daemon's. A task is in a `column` (`backlog`, `todo`, `doing`,
`review`, `done`, `discarded`; open: a client shows a column it does not know apart) at a place,
`order`, a whole number the daemon gives: a client shows a column's tasks by it, the lowest
first. A new task goes at the end of its column, `backlog` unless `create` names another. An
`update` with `column` and/or `before` (the `workId` of a task of the same project in the column
it goes to) moves it there, before that task or at the column's end; a place between two takes
the middle of their gap (places are 2^20 apart at first), so a move changes no other task while
there is room, and when there is none the column is numbered again: each task given a new place
is a change of its own, at its next revision, told as `work/changed` after the one moved. A task
also has a `note` (0 to 20 000 characters, any lines), the `worker` that holds it (a short name:
1 to 40 of `A-Z a-z 0-9 - _ . :`, not `person` or `agent`), why it is `blocked` and the `result`
handed in (0 to 2000 characters each); an update sets each, and an empty one clears it (`worker:
""` releases the task). `comment` (1 to 2000 characters) is a step with those words, a change
even alone. Each task keeps its last 50 `steps`, the oldest first: `{at, by, device, to?,
text?}`. A move to another column is a step of its own (`to`), and so is each comment, result and
reason given (`text`), in that order: an update that moves a task, comments and hands in leaves
three. A result or a reason cleared (`""`), a note, a title or a worker set leaves none.

`create`, `update` and `delete` take `actor`, who makes the change: `{"kind":"person"}` (absent,
the same), `{"kind":"agent"}` (the main agent) or `{"kind":"worker","name":…}`. It is a label of
the process, written in the step; what a device may do is still its grant's. A worker changes and
deletes only its own task or one nobody holds, and names only itself as `worker`. Only a person
moves a task into `done`. The agent or a worker moving a task into `doing` takes it: it holds it
after (the agent holds the tasks with no worker), unless the update names the `worker` itself.
For the agent or a worker, a change after which the task counts for its holder (in `doing`, not
blocked, not archived) when it did not count for that holder before (a move, a worker named, a
block cleared, a restore) is refused with `-32602` and the reason when the holder already holds
the project's `doingLimit` of such tasks. A person may go past it. A task leaving `doing` is
unblocked unless the update sets `blocked` itself. A move that numbers its column again is a
change even when the task keeps its own place. `limit` sets a project's `doingLimit` (`doing`, 1 to 9;
1 until set), the project by `projectId` or a folder (`root`; a folder with no task yet is given
a project id), once per `operationId` like every change, with `sessions.configure` (and
`sessions.read`) on its root. `list` answers the project's `doingLimit`; the change is told to
the clients that may read the project as `work/projectChanged` with the project (`projectId`,
`root`, `doingLimit`) and the cursor, and `since` gives each project changed after the cursor in
`projects`.

A task's `resources` are what it links to, at most 32, in the order added: a file or folder
under its root (`{"kind":"file","path":"src/login.rs"}`, a path relative to the root with no `.`
or `..` part), a branch of a repository there (`{"kind":"gitBranch","repoPath":"vendored",
"branch":"fix/login"}`, `repoPath` absent for the root's own; a name Git takes) or a terminal of
the daemon (`{"kind":"terminal","terminalId":…}`, open, reachable by the device and opened in the
root or under it when added). A link is a reference only: nothing is made, read or deleted through
it, one to a file, branch or terminal that is gone stays and harms nothing, and deleting the task
leaves each as it is; a terminal's id is a run's own, so after a restart it names one that is
gone. A device sees a file or branch link with `files.read` on the root and a terminal link with
`terminals.shell` there, and adds or takes off only the links it sees (`-32003` for another), so
its change never loses one it cannot see. A link held already is added once; one not held is
taken off as nothing.

`export` gives a project's tasks (by `projectId` or a folder in it, `root`) or one task
(`workId` alone) whole for the client to save: `format` (1, raised with any change a reader of a
saved export must follow), `projectId`, `root` and `work`, each task as `get` answers it to this
device, archived ones too, never a file's content, a chat's history, a terminal's output or a
secret; the daemon writes nothing. A project comes in pages of 100 in the order the tasks were
made, with `nextPage` while more follow (sent back as `page`). Every page of one export is of the
state the first page was read at: a change to the project or to the grants after it answers the
next page with `reset: true` and no task, and the client exports again.

Access is the project root's (S1): `sessions.read` to list, read or hear of a task,
`sessions.start` and `sessions.read` to make one, `sessions.configure` to change one,
`sessions.delete` to delete one. A task a
device may not read is answered as one that does not exist (`-32602`), so its title is never
shown; an operation sent again is checked against the grant before its receipt answers it. A
task's chat (`sessionId`) must be one of the daemon's sessions, in the task's root or a folder
under it, in a harness the device may list (`-32602` for an unknown chat or one elsewhere,
`-32003` for a harness it may not list); a task is shown with its chat only to a device that
may list that chat's harness, and without it to the others.

```jsonl acp-v2
{"jsonrpc":"2.0","id":51,"method":"_ai.localix/work/create","params":{"operationId":"op-1","root":"/Users/me/app","title":"Review the diff"}}
{"jsonrpc":"2.0","id":51,"result":{"work":{"workId":"w-5b03c1d29e8f4a17","projectId":"p-02aa41c9d8e7f6b5","root":"/Users/me/app","title":"Review the diff","revision":1,"createdAt":"2026-12-12T10:00:00Z","updatedAt":"2026-12-12T10:00:00Z","column":"backlog","order":1048576,"steps":[{"at":"2026-12-12T10:00:00Z","by":{"kind":"person"},"device":"local","to":"backlog"}]}}}
{"jsonrpc":"2.0","id":52,"method":"_ai.localix/work/update","params":{"operationId":"op-2","workId":"w-5b03c1d29e8f4a17","revision":1,"title":"Ship it"}}
{"jsonrpc":"2.0","id":52,"result":{"work":{"workId":"w-5b03c1d29e8f4a17","projectId":"p-02aa41c9d8e7f6b5","root":"/Users/me/app","title":"Ship it","revision":2,"createdAt":"2026-12-12T10:00:00Z","updatedAt":"2026-12-12T10:05:00Z","column":"backlog","order":1048576,"steps":[{"at":"2026-12-12T10:00:00Z","by":{"kind":"person"},"device":"local","to":"backlog"}]}}}
```

A worker takes the task into `doing` (it holds it now), a second past the project's limit is
refused, and a person raises the limit:

```jsonl acp-v2
{"jsonrpc":"2.0","id":53,"method":"_ai.localix/work/update","params":{"operationId":"op-3","workId":"w-5b03c1d29e8f4a17","revision":2,"column":"doing","actor":{"kind":"worker","name":"tests"}}}
{"jsonrpc":"2.0","id":53,"result":{"work":{"workId":"w-5b03c1d29e8f4a17","projectId":"p-02aa41c9d8e7f6b5","root":"/Users/me/app","title":"Ship it","revision":3,"createdAt":"2026-12-12T10:00:00Z","updatedAt":"2026-12-12T10:06:00Z","column":"doing","order":1048576,"worker":"tests","steps":[{"at":"2026-12-12T10:00:00Z","by":{"kind":"person"},"device":"local","to":"backlog"},{"at":"2026-12-12T10:06:00Z","by":{"kind":"worker","name":"tests"},"device":"local","to":"doing"}]}}}
{"jsonrpc":"2.0","id":54,"method":"_ai.localix/work/update","params":{"operationId":"op-4","workId":"w-9e8f4a175b03c1d2","revision":1,"column":"doing","actor":{"kind":"worker","name":"tests"}}}
{"jsonrpc":"2.0","id":54,"error":{"code":-32602,"message":"Invalid params","data":{"reason":"tests holds 1 task(s) in doing, the project's limit is 1: hand one in, block it or release it first"}}}
{"jsonrpc":"2.0","id":55,"method":"_ai.localix/work/limit","params":{"operationId":"op-5","projectId":"p-02aa41c9d8e7f6b5","doing":2}}
{"jsonrpc":"2.0","id":55,"result":{"project":{"projectId":"p-02aa41c9d8e7f6b5","root":"/Users/me/app","doingLimit":2}}}
```

### `_ai.localix/computer/status`, `computer/begin`, `computer/end`

Using the computer from a turn: an agent's tool call working one approved app of this machine's
own session while the person is away, and in the locked mode while the screen stays locked. The
daemon decides and keeps the permit; acting on the screen is the machine's own component's, a
separate local program, never the network daemon. This build has no component, so the state is
`unavailable` and nothing begins. There is no call to unlock the machine, here or anywhere.

Every call names the client's computer protocol (`version: 1`); another is refused with `-32014`
and `reason: "version"`, and only a client that named it is told `_ai.localix/computer/changed`.
`status` answers the state (`unavailable`, `off`, `ready`, `active`, `paused`, `check`), whether
the owner turned on the locked mode, why the last permit ended, and the active permit's id to a
device that may use the computer.

`begin` asks for a permit for one tool call (`toolCallId`) of a session whose turn runs, for one
app (`app`, a bundle id), locked or not. It is off by default; every condition must hold at once,
and each failure is `-32014` with its reason: the device's grant allows `computer.use`, and
`computer.locked` for the locked mode (no built-in grant allows either, the owner's and `local`'s
included), and `sessions.prompt` in the session's folder and harness (`not_granted`, as for a
session there is not, or one this device may not know of); the
component is there (`unavailable`), the owner turned the mode on, the locked mode too when asked
(`off`); no person touched the machine since (`paused`) and the last end was confirmed
(`check`); the owner approved the app (`app`); the turn runs (`no_turn`); no other permit is
active on the machine (`busy`); the tool call had none in this turn (`repeated`). The caller is
answered once the component says it began (within 5 s, else `expired`), with the permit and its
last moment, at most 60 s on. A permit lives in memory only: a client back, a daemon run again
or the call sent again never bring one back.

A permit ends with its moment (`expired`), `end` (`stopped`, any device that may use the
computer), its caller leaving (`left`), its turn ending (`turn_ended`), the device's grant no
longer allowing it (`regranted`), or the component (`component`). A person's keyboard or pointer
ends it (`touched`) and pauses everything (`paused`) until they unlock the machine by hand; the
action is not done again. The machine counts as `active` until the component confirms the end;
an end it does not confirm locked again leaves it to be looked at (`check`) until the person
unlocks it. The log keeps the reason, the ids and the app's bundle id, never the screen, input,
the clipboard or the tool call.

```jsonl acp-v2
{"jsonrpc":"2.0","id":60,"method":"_ai.localix/computer/status","params":{"version":1}}
{"jsonrpc":"2.0","id":60,"result":{"version":1,"state":"unavailable","locked":false}}
{"jsonrpc":"2.0","id":61,"method":"_ai.localix/computer/begin","params":{"version":1,"sessionId":"af4a1967-ae00-4173-b606-a2e68a8ccfac","toolCallId":"t-1","app":"com.example.Notes","locked":true}}
{"jsonrpc":"2.0","id":61,"error":{"code":-32014,"message":"using the computer was refused","data":{"reason":"not_granted"}}}
```

### `_ai.localix/projects/list`, `projects/open`, `projects/close`, `projects/pin`, `projects/forget`

The projects the person opened: one list for the machine, kept in `daemon.db` (it survives a
restart), so every client shows the same recent and pinned projects and hears when another
changes them. A project is a folder by its root: `open` takes any folder (`path`, absolute) and
records the nearest folder at or above it that holds `.git` (a repository's folder, or a
worktree's or submodule's file), else the folder itself, by its real path; the walk up stops
below the person's home, so a home kept under git takes in no folder beneath it. A project is
`path` (its root), `name` (the root's last segment), `pinned`, `openedAt` (when it was last
opened) and `repo` (whether its root held `.git` then).

The list is in one order: the pinned first, in the order they were pinned, then the rest by
`openedAt`, the last opened first. `open` answers the project (`project`), made or with its
`openedAt` brought to now; it stays first among the unpinned. `pin` with `pinned: true` puts a
project last among the pinned, with `false` back among the rest by when it was opened; `forget`
takes it off the list. Both answer the whole list (`projects`). The list holds at most 100
projects; past that the one opened longest ago that is not pinned goes. At most 32 are pinned:
a pin past that, or of a root not on the list, is refused with `-32602` and its reason in
`data`. A folder that is not there, or a file, is `-32602` as any root is. A change that leaves
the list as it was (pinning a pinned one, forgetting one not listed) is answered and neither
written nor told. A change is kept by the store before it is answered; then every client that
advertised the extension is sent `_ai.localix/projects/changed` with the list as its device may
read it, the one that made the change too.

The browser's chats' folder (`~/.localix/chrome`, which the daemon makes for this machine's
browser), and any folder inside it, is that client's working place, not one of the person's
projects: `open` there answers the project as above, but nothing is recorded, held, kept warm or
told, and it never shows in the list.

`open`, `pin` and `forget` need `files.read` for the root (scoped by the device's folders; a
root found above a folder the device may read is refused with `-32003`). `list` is free and
answers only the projects whose root the device may read. `close` is free: it lets go of this
connection's hold of a project, as leaving does, and answers `{}`.

A project some connection holds open (opened on it and not closed, the connection still there)
is warm: the daemon follows its root with the same watch `files/watch` uses and keeps its
`files/search` listing read and ready, so the first search in it answers at once and later ones
never list it again until something under it changes. It cools when no connection holds it, or
when it leaves the list. The person's home is never warm. Nothing about warmth is on the wire.

```jsonl acp-v2
{"jsonrpc":"2.0","id":51,"method":"_ai.localix/projects/open","params":{"path":"/Users/ana/code/shop/src"}}
{"jsonrpc":"2.0","id":51,"result":{"project":{"path":"/Users/ana/code/shop","name":"shop","pinned":false,"openedAt":"2026-12-09T10:00:00.000Z","repo":true}}}
{"jsonrpc":"2.0","id":52,"method":"_ai.localix/projects/pin","params":{"path":"/Users/ana/code/shop","pinned":true}}
{"jsonrpc":"2.0","id":52,"result":{"projects":[{"path":"/Users/ana/code/shop","name":"shop","pinned":true,"openedAt":"2026-12-09T10:00:00.000Z","repo":true},{"path":"/Users/ana/notes","name":"notes","pinned":false,"openedAt":"2026-12-08T17:30:00.000Z","repo":false}]}}
{"jsonrpc":"2.0","id":53,"method":"_ai.localix/projects/forget","params":{"path":"/Users/ana/notes"}}
{"jsonrpc":"2.0","id":53,"result":{"projects":[{"path":"/Users/ana/code/shop","name":"shop","pinned":true,"openedAt":"2026-12-09T10:00:00.000Z","repo":true}]}}
{"jsonrpc":"2.0","id":54,"method":"_ai.localix/projects/close","params":{"path":"/Users/ana/code/shop"}}
{"jsonrpc":"2.0","id":54,"result":{}}
{"jsonrpc":"2.0","id":55,"method":"_ai.localix/projects/list","params":{}}
{"jsonrpc":"2.0","id":55,"result":{"projects":[{"path":"/Users/ana/code/shop","name":"shop","pinned":true,"openedAt":"2026-12-09T10:00:00.000Z","repo":true}]}}
```

### `_ai.localix/daemon/info`, `daemon/restart`, `daemon/logs`, `daemon/logs/follow`

The daemon itself, for whoever manages the machine: only a device with `devices.manage` (the
`owner` profile, and the unlisted `local` device) may call these four; any other is refused with
`-32003`.

`info` is what the daemon is, read anew at each call: its version, start and uptime (as
`machine/info` says them), the newest protocol number it speaks, its process id, its folder, its
log's file (absent when it logs to its error output), the socket and the TCP address it listens
on (absent on stdio, and without a port), its store (path, format, bytes with its write-ahead
log), its link (`off`, `up` or `down`, the relay's address and since when; absent when this
process keeps none; never a credential), its program's file and whether it lies under the
daemon's own folder (`own`) or not (`elsewhere`), and `restartable`.

`restart` runs the daemon again in place. It is answered `{}` at once; from then on a new
`session/prompt` is refused with `-32600`, the turns in flight are waited for at most 30 seconds,
every harness is stopped and the store's writes answered as for a stop, every connection closes,
and the same program file runs again in the same process with the same arguments and environment,
so its process id stays. A client connects again and says `initialize` to the new daemon. Only
`localixd serve` restarts, on a system that can run a program again in its own process (not
Windows); elsewhere `restartable` is false and the call is refused with `-32600`, `data.reason`
saying why. A stop asked during the wait (SIGTERM) wins: the daemon ends and does not come back.

`logs` answers the last `lines` (200 when absent, 1 to 2000) of the daemon's log file, oldest
first, of `level` and above when one is named (`warn`, then `info`, then `debug`), reading the file
moved aside before it when the file alone has too few. Each line the daemon wrote is a `line`
entry: its moment, level, event and fields, every field a string; anything else in the file (a
crash's message), and a line longer than 4096 bytes cut there, is a `text` entry, given whatever
the level. Lines are written at the level `LOCALIXD_LOG` names (`warn` by default), so a less
important one is in no file. A daemon that logs to its error output answers no entries and no
`file`. `logs/follow` with `on` true sends this connection `_ai.localix/daemon/log` with each line
the daemon writes from then on, until it calls again with `on` false or closes; with nobody
following, nothing is collected. A device lowered out of `devices.manage` is sent no line written
from then on.

The log never holds a credential: a field named like a secret (`token`, `authorization`,
`cookie`, `ticket`, `secret`, `password`, `apikey`…) is written `[redacted]`, and a bearer
credential or a `token=`, `ticket=`, `key=` value inside any text is cut out as the line is
written, as is a sign-in's code: an OAuth return's `code=` and `state=`, a device flow's
`device_code=` and `user_code=` (a field named `userCode` or `deviceCode` is `[redacted]`); what a
terminal's program writes is never a log line; `logs` and `follow` give the lines as written. A secret in a field of another name and
in no such form would be written as it is, so a field that may carry one is named so.

```jsonl acp-v2
{"jsonrpc":"2.0","id":51,"method":"_ai.localix/daemon/info","params":{}}
{"jsonrpc":"2.0","id":51,"result":{"daemon":{"version":"0.7.0","startedAt":"2026-12-08T09:00:00.000Z","uptimeSeconds":120},"protocol":5,"pid":4242,"folder":"/home/ada/.localixd","logFile":"/home/ada/.localixd/daemon.log","socket":"/home/ada/.localixd/daemon.sock","store":{"path":"/home/ada/.localixd/daemon.db","format":7,"bytes":40960},"link":{"state":"up","url":"https://remote.example.com","since":"2026-12-08T09:00:01.000Z"},"program":{"path":"/home/ada/.localixd/bin/localixd","place":"own"},"restartable":true}}
{"jsonrpc":"2.0","id":52,"method":"_ai.localix/daemon/logs","params":{"lines":2,"level":"info"}}
{"jsonrpc":"2.0","id":52,"result":{"entries":[{"kind":"line","at":"2026-12-08T09:00:00.120Z","level":"info","event":"socket.listening","fields":{"path":"/home/ada/.localixd/daemon.sock"}},{"kind":"text","text":"thread 'main' panicked"}],"file":"/home/ada/.localixd/daemon.log"}}
{"jsonrpc":"2.0","id":53,"method":"_ai.localix/daemon/logs/follow","params":{"on":true}}
{"jsonrpc":"2.0","id":53,"result":{}}
{"jsonrpc":"2.0","id":54,"method":"_ai.localix/daemon/restart","params":{}}
{"jsonrpc":"2.0","id":54,"result":{}}
```

### `_ai.localix/mcp/serve`

An application's window serves an MCP server to every chat here with none of its own open: what
`"ai.localix/everyChat": true` says on a server of a chat
([MCP servers a client serves](#mcp-servers-a-client-serves-acp)), said by the connection itself,
once after `initialize`, until it closes. So a chat begun on a phone, which names a server of the
same `name`, finds the window's tools though the window is at its first page.

```jsonl acp-v2
{"jsonrpc":"2.0","id":47,"method":"_ai.localix/mcp/serve","params":{"name":"window","serverId":"window/app"}}
{"jsonrpc":"2.0","id":47,"result":{}}
```

A chat's calls come as `mcp/message` with the id `<name>/<chat>`, as for any chat the connection did
not declare the server in, never with the `serverId` said here. Said twice it changes nothing. A
connection serves at most 32 servers so; one more is `-32602`. It is for a client on this machine
alone: any other is refused `-32003`, `data.reason` `not-here`. `initialize` says `mcpServe: true` in
`ai.localix/daemon` where the daemon takes it.

### `_ai.localix/browser/serve` and `browser/call`

The machine's browser: the MCP server a browser's extension serves (its tabs, pages, clicks and
typing), offered to the person's other programs on this machine, so one of them can drive the
person's own browser with their sign-ins. The extension's connection says it serves it under its
own `serverId`, answered `{}`:

```jsonl acp-v2
{"jsonrpc":"2.0","id":48,"method":"_ai.localix/browser/serve","params":{"serverId":"srv-b"}}
{"jsonrpc":"2.0","id":48,"result":{}}
```

The last connection to say so serves the browser, and a connection's close forgets its own
declaration: the one that said so before it, if it is still connected, serves again (two
profiles of a browser with the extension, the later one closed). A program calls it with one MCP
request, its `method` and `params` passed on as they came:

```jsonl acp-v2
{"jsonrpc":"2.0","id":49,"method":"_ai.localix/browser/call","params":{"method":"tools/call","params":{"name":"tabs","arguments":{}}}}
{"jsonrpc":"2.0","id":49,"result":{"content":[{"type":"text","text":"2 tabs"}]}}
```

The daemon relays it to the serving connection as the very `mcp/message` a chat's bridge sends
([MCP servers a client serves](#mcp-servers-a-client-serves-acp)), with a fresh `requestId` and no
chat, so the extension answers both alike. Its `_meta` names the caller, `ai.localix/caller`: the
calling connection's number, the same for each of its calls and another for every other
connection in the daemon's run, so the browser keeps each caller's tabs apart and one program
never reaches the tabs another opened:

```json acp-v2 MessageMcpRequest
{
  "serverId": "srv-b",
  "requestId": "localixd-browser-1",
  "method": "tools/call",
  "params": { "name": "tabs", "arguments": {} },
  "_meta": { "ai.localix/caller": 7 }
}
```

Its MCP result is the call's result. An MCP error, or an ACP error the extension answers with, is
the call's error with the same code and message. A browser that does not answer within 120
seconds is sent `$/cancel_request` and the call fails `-32603`; a caller that leaves has its calls
withdrawn from the browser. The calls share the bridge's bound, 256 waiting at once. With no
connection serving the browser (it is closed, or the extension not installed), the call is
refused at once with `-32012`:

```json acp-v2 _ai.localix/browser/call
{
  "jsonrpc": "2.0",
  "id": 50,
  "error": {
    "code": -32012,
    "message": "no browser is connected: it is closed, or its extension is not installed",
    "data": { "reason": "no_browser" }
  }
}
```

`serve` is only for the device `browser` and `call` only for `local` ([Devices and
grants](#devices-and-grants)); `initialize` says `browser: true` in `ai.localix/daemon` where the
daemon offers both.

## Notifications of the extension

The daemon sends these to clients that advertised the extension, each only to devices that may
read what it says.

`_ai.localix/sessions/changed`: a session this client could list was created (one made here: at
its first turn), updated (its turn
started, waits on the person or ended, its title changed) or deleted, here or by the harness
outside the daemon. `session` is the entry as `session/list` would give it now, absent for
`deleted`; `cursor` is the list's place after the change.

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/sessions/changed",
  "params": {
    "op": "deleted",
    "sessionId": "6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03",
    "cursor": "Lm2pQ7xR4vNa:16"
  }
}
```

`_ai.localix/sessions/pending`: a harness's first read ended, whole or failed.

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/sessions/pending",
  "params": {
    "cursor": "Lm2pQ7xR4vNa:14",
    "pending": [],
    "failed": [
      {
        "harness": "codex-acp",
        "code": -32603,
        "message": "Codex did not start; `localixd harness check codex-acp` says why"
      }
    ]
  }
}
```

`_ai.localix/queue/changed`: the queue of a session this client watches changed. A prompt was put,
edited, sent or taken out, or the queue stands or goes on. `queue` is the whole of it now, the next
to go first and light, never a difference; the client that made the change is told too.

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/queue/changed",
  "params": {
    "sessionId": "6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03",
    "queue": {
      "prompts": [
        {
          "key": "5d0e9a43-1c7b-4f6e-8a21-9b3c2d4e5f61",
          "prompt": [{ "type": "text", "text": "then run the tests" }],
          "at": 1795953600000,
          "state": "waiting"
        }
      ],
      "stands": 1795953000001,
      "held": { "reason": "cancelled" }
    }
  }
}
```

`_ai.localix/harnesses/changed`: a harness was installed, upgraded, removed or found missing, or offers other
models than it did (its models are asked with `session/options`).
It carries every harness the device may use, as `harnesses/list` gives them, and the ids that
changed.

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/harnesses/changed",
  "params": {
    "harnesses": [
      { "id": "claude-acp", "name": "Claude Code", "state": "ready", "source": "installed" }
    ],
    "changed": ["codex-acp"]
  }
}
```

`_ai.localix/harnesses/preparing`: the daemon is making harnesses ready
([harnesses](harnesses.md#adapters-installed-on-their-own)), sent whole each time a step moves.
A step's `kind` is `registry` (the registry's first fetch), `runtime` (a Node.js of the daemon's
own), `adapter` (one adapter installed or upgraded, with its `harness`, `name` and `version`) or
`install` (an agent a client asked to add, with its `harness`);
its `state` is `waiting`, `running`, `done` or `failed`, with an `error` when it failed. `done` is
true once every step has ended; `harnesses/changed` follows. While a step runs and downloads,
`received` is how many bytes it has so far and `size` how many it downloads in all; `size` is
absent until it is known, and both are when the daemon counts nothing (npm resolves, or downloads
by itself). They are told as they move, at most about four times a second, and the last of them
stays until the step ends: what is left then is unpacking and installing. Steps of a harness the device may
not use are left out.

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/harnesses/preparing",
  "params": {
    "steps": [
      {
        "kind": "adapter",
        "harness": "claude-acp",
        "name": "Claude Code",
        "version": "0.13.0",
        "state": "done"
      },
      {
        "kind": "adapter",
        "harness": "codex-acp",
        "name": "Codex",
        "version": "0.4.0",
        "state": "running",
        "received": 61155047,
        "size": 148284980
      }
    ],
    "done": false
  }
}
```

`_ai.localix/usage/changed`: a harness's usage reads differently now (after `usage/watch`).

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/usage/changed",
  "params": {
    "usage": [
      {
        "harness": "claude-acp",
        "state": "ok",
        "windows": [{ "id": "five_hour", "label": "5-hour", "usedPercent": 43 }],
        "checkedAt": "2026-11-29T12:03:00Z",
        "ageMs": 0,
        "stale": false
      }
    ]
  }
}
```

`_ai.localix/models/favorites_changed`: the starred models changed, from any client: the whole
list now, in the order starred. Sent after a change that altered the list, not for one that
changed nothing.

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/models/favorites_changed",
  "params": { "favorites": ["gpt-5"] }
}
```

`_ai.localix/prefs/changed`: a setting changed, from any client: every setting now, each key with
its value. Sent after a change that altered the map, not for one that changed nothing.

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/prefs/changed",
  "params": { "prefs": { "desktop.theme": "dark" } }
}
```

`_ai.localix/screens/changed`: a client started or stopped one of the machine's devices: all of them
now, as `screens/list` answers. Told as the program's bytes come, as the steps of a `setup` go, as a start begins and as a start or a stop ends, whatever came of
it, to every client whose device may use them (`terminals.shell`). A device started by other means is
seen at the next list.

`_ai.localix/voice/changed`: where speaking stands changed, whole, as `voice/read` answers it. Sent to the
connections that asked any of `voice/read`, `add`, `remove` and `languages`; the bytes of a download at
most four times a second.

`_ai.localix/voice/heard`: what was heard of a voice so far, to its connection alone. `settled` is what
will not change any more, and only grows; `open` is what is still being decided; `level` is how loud
it is, from 0 to 1; `language` is the one it is taken for, `null` until that is known. `done`, where it is
there, is how likely who speaks has finished what they say, from 0 to 1: it is told a quarter of a second into the
silence after them and once more after half a second, from the sound and the words, and is left out again as they
go on. From a half on it is likelier than not, in every language it is told in: English, Russian, Ukrainian, Spanish,
Italian and Portuguese (`crates/localixd/src/voice/manifest.json`, `ends`). Near 1 there is nothing to wait for; under a quarter they are thinking.

`_ai.localix/voice/ended`: a voice ended by itself, to its connection alone, with `why`: `silent`,
`too-long`, `microphone-refused` (the system lets the daemon record nothing), `no-microphone`, or `broken`: it
could not be heard further, which ends that voice alone. No more is told of it, and what was heard so far is the
client's to keep. A voice its client finished or cancelled is not told.

`_ai.localix/voice/spoke`: the next sound of a text its connection asked to be said: `data` is base64 of mono
16-bit little-endian samples at 44.1 kHz, whole ones and at most 32 KiB of them.

`_ai.localix/voice/spoken`: all of that text was sent; or it ended before, with `why` as of `voice/ended`, and `null`
otherwise. Nothing is told of a text that was cancelled or gave way to another.

`_ai.localix/computer/changed`: where using the computer stands changed, as `computer/status`
answers it; only to a client that named the computer protocol.

`_ai.localix/work/changed`: a task was made or changed, from any client: the task as `work/get`
answers it (`work`) and the cursor `work/since` continues from (`cursor`). Sent only to clients whose device may read its project (`sessions.read`).

`_ai.localix/work/deleted`: a task was deleted, from any client: the task gone (`deleted`: its
`workId`, `projectId`, `root` and the `revision` it went at) and the cursor `work/since` continues
from. Sent only to clients whose device may read its project.

`_ai.localix/work/projectChanged`: a project's `doingLimit` changed, from any client: the project
(`project`: its `projectId`, `root` and `doingLimit`) and the cursor `work/since` continues from.
Sent only to clients whose device may read it.

`_ai.localix/projects/changed`: the projects changed, from any client: the whole list in its
order, as the device of the connection told may read it. Sent after a change that altered the
list, not for one that changed nothing.

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/projects/changed",
  "params": {
    "projects": [
      {
        "path": "/Users/ana/code/shop",
        "name": "shop",
        "pinned": true,
        "openedAt": "2026-12-09T10:00:00.000Z",
        "repo": true
      }
    ]
  }
}
```

`_ai.localix/daemon/log`: lines the daemon wrote, oldest first, sent only to the connections that
follow its log (`_ai.localix/daemon/logs/follow`), as `daemon/logs` reads them. `missed` counts
the lines written since the last notification that are not among these, as the daemon wrote them
faster than they could be sent; it is absent when none was.

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/daemon/log",
  "params": {
    "entries": [
      {
        "kind": "line",
        "at": "2026-12-08T09:00:05.000Z",
        "level": "warn",
        "event": "link.down",
        "fields": { "error": "connection refused" }
      }
    ]
  }
}
```

`_ai.localix/files/changed`: folders under a watched root changed. `dirs` are the folders whose
entries or files changed (`""` is the root), or `null` when too much changed to say: read again
what is open. `git` says something under `.git` changed; `dropped` says the daemon stopped
watching the root (the least recently used goes first).

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/files/changed",
  "params": { "root": "/home/ana/shop", "dirs": null, "git": true, "dropped": false }
}
```

`_ai.localix/session/gap`: a watcher did not get every update of a session after its cursor.
`restart` (the cursor is of another run of the stream) and `expired` (older than the daemon keeps)
mean the whole history follows: drop what was folded. `behind` means the client read too slowly;
it resumes after `cursor`.

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/session/gap",
  "params": {
    "sessionId": "6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03",
    "reason": "behind",
    "cursor": "Kq3vX9mT2bLw:120"
  }
}
```

`_ai.localix/session/state`: what runs in a session, for a v1 client that put
`ai.localix/state` in its `clientCapabilities._meta`, and only for it. It is v2's `state_update`
of that session, a snapshot each time: `state` (`running`, `idle`, `requires_action`, `unknown`
or another the harness names), `stopReason` when the harness gave one, and `background`, every
piece of work running beside the turn, its items exactly as the harness sent them: a command
(`terminal`, `terminalId`), a tool call's watcher, workflow or wakeup (`tool_call`, `toolCallId`),
a subagent with anything running (`subagent`, `sessionId`), or a `_` kind of the harness's own.
No `background` means the harness does not report it, not that nothing runs; `[]` means nothing
runs. `_meta` is the `session/update`'s own, its cursor among it. A subagent's own session's
snapshot comes under the subagent's `sessionId`, to a client that took `subagents`. It comes in
order with the session's other updates; a client that opens a session while a turn runs gets
that turn's snapshots from its start, as a v2 client gets its `state_update`s, and nothing kept
from turns before.

```json acp-v1
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/session/state",
  "params": {
    "sessionId": "6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03",
    "state": "idle",
    "stopReason": "end_turn",
    "background": [
      { "type": "terminal", "terminalId": "toolu_01B6" },
      { "type": "tool_call", "toolCallId": "toolu_01C2" },
      { "type": "subagent", "sessionId": "9a4e7c21-55d0-4b8e-a1f3-2c6d8e0b7f14" }
    ],
    "_meta": { "ai.localix/cursor": "Kq3vX9mT2bLw:130", "ai.localix/at": 1764460800000 }
  }
}
```

`_ai.localix/session/terminal`: a command's output, for a v1 client that put
`ai.localix/terminals` in its `clientCapabilities._meta`, and only for it. `update` is the v2
`terminal_update` or `terminal_output_chunk` exactly as the harness sent it (`command`, `output`
and `data` in base64, `exitStatus`); `_meta` is the `session/update`'s own, its cursor among it.
It comes in order with the session's other updates.

```json acp-v1
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/session/terminal",
  "params": {
    "sessionId": "6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03",
    "update": {
      "sessionUpdate": "terminal_update",
      "terminalId": "toolu_01B6",
      "output": { "data": "aGVsbG8K" }
    },
    "_meta": { "ai.localix/cursor": "Kq3vX9mT2bLw:121", "ai.localix/at": 1764460800000 }
  }
}
```

`_ai.localix/auth/changed`: the machine's sign-in moved: an attempt began, ended or was
replaced, the person signed in or out, the issuer stopped taking the sign-in, or the account
could not be kept. The whole snapshot, as `_ai.localix/auth/status` gives it, to every client.

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/auth/changed",
  "params": {
    "state": "signedIn",
    "account": {
      "issuer": "https://id.localix.ai",
      "subject": "8d1f0a3c",
      "email": "ana@example.com",
      "emailVerified": true,
      "name": "Ana"
    }
  }
}
```

`_ai.localix/trust/changed`: the account's trust log as this machine holds it moved: an entry
read or written, a request to join begun or ended, a conflict or a split found. The whole state,
as `_ai.localix/trust/state` gives it, to every client.

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/trust/changed",
  "params": {
    "standing": "joining",
    "device": "6d2b8e4f1a3c5d7e9f0a1b2c3d4e5f60",
    "logId": "0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a",
    "seq": 1,
    "head": "7dd75034de97ce5ba3e97c5af39f8e3a2d735af96b2b855693af0429d049cd0c",
    "fingerprint": "4CYE-TXT4-4F3T-FY8J",
    "devices": [
      {
        "device": "34750f98bd59fcfc946da45aaabe933b",
        "name": "mac",
        "platform": "macos",
        "added": 1,
        "this": false
      }
    ],
    "enrollKeys": [],
    "joining": { "rid": "CwsLCwsLCwsLCwsLCwsLCw", "code": "659 230" }
  }
}
```

`_ai.localix/trust/request`: a step of an enrolment, to the devices allowed `devices.manage`. On
a device of the log (`side` `approve`), another device asks to join, and later how its request
ended; on the machine that asks (`join`), the code it shows once both sides have it, then how it
ended (`added`, `denied`, `mismatch`, `commitment`, `timeout`, `accepted`, `limited`, `user`,
`busy` and `unavailable` when every device of the log declined it, `approverGone` when the one
that accepted could not finish, `trustConflict` when the log refused the add). A request lives on
the relay, not on a socket: a link that drops and comes back asks again with the identical
request rather than ending it.

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/trust/request",
  "params": {
    "rid": "CwsLCwsLCwsLCwsLCwsLCw",
    "side": "approve",
    "name": "box",
    "platform": "linux"
  }
}
```

`_ai.localix/access/changed`: this connection's device was granted something else
(`access.toml` changed, read again by the daemon's watch of it): the whole new grant, as
`initialize` gave it. What the client asks next is gated by it.

```json acp-v2
{
  "jsonrpc": "2.0",
  "method": "_ai.localix/access/changed",
  "params": {
    "access": {
      "device": "web-3fa2c9d1",
      "name": "Phone",
      "decisions": {
        "sessions.read": "allow",
        "sessions.prompt": "deny",
        "sessions.approve": "deny",
        "sessions.cancel": "deny",
        "sessions.start": "deny",
        "sessions.configure": "deny",
        "sessions.delete": "deny",
        "fs.browse": "deny",
        "files.read": "allow",
        "files.write": "deny",
        "git.write": "deny",
        "usage.read": "allow",
        "agents.login": "deny",
        "mcp.local": "deny",
        "terminals.shell": "deny",
        "computer.use": "deny",
        "computer.locked": "deny",
        "daemon.update": "deny",
        "devices.manage": "deny",
        "account.manage": "deny"
      }
    }
  }
}
```

The one request the daemon sends a client of its own is `_ai.localix/access/ask`
([Asks](#asks)).

## `_meta` keys

Only the daemon writes `ai.localix/*` keys, after it has cut them from whatever a client or a
harness sent (D4); between a client and a harness only trace keys cross. A client writes these:
`ai.localix/protocol` and `ai.localix/product` in its `initialize` (a v1 client also
`ai.localix/terminals` and `ai.localix/state`), `ai.localix/harness` on `session/new` and
`session/options`, `ai.localix/kind` on `session/new`, and `ai.localix/everyChat` on a server it
names.

| Key                    | Where                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ai.localix/protocol`  | `capabilities._meta` of `initialize`, both ways                                                                                                              |
| `ai.localix/daemon`    | the `initialize` result's `_meta`                                                                                                                            |
| `ai.localix/harness`   | a session (`session/new`, `session/resume` results), each list entry and each model group; on `session/new` and `session/options` params, the harness picked |
| `ai.localix/turn`      | each list entry, and the session of `_ai.localix/sessions/changed`                                                                                           |
| `ai.localix/origin`    | each list entry, and the session of `_ai.localix/sessions/changed`: where the session came from                                                              |
| `ai.localix/kind`      | `session/new` params: what the session is for; the `session/new` and `session/resume` results of one that is no chat                                          |
| `ai.localix/product`   | `capabilities._meta` of a client's `initialize`: the product it is; each list entry, and the session of `_ai.localix/sessions/changed`: whose it is           |
| `ai.localix/app`       | each list entry, and the session of `_ai.localix/sessions/changed`: the program it is at work in                                                             |
| `ai.localix/list`      | the `session/list` result                                                                                                                                    |
| `ai.localix/cursor`    | the params of every `session/update` the daemon sends a watcher, and of `replay_complete`                                                                    |
| `ai.localix/at`        | the params of every numbered `session/update`                                                                                                                |
| `ai.localix/place`     | the update of every numbered `session/update`, live or as history; not the `replay_complete` the daemon makes itself                                         |
| `ai.localix/prompt`    | a live `user_message` or `user_message_chunk` for a prompt                                                                                                   |
| `ai.localix/history`   | the `replay_complete` of a tail                                                                                                                              |
| `ai.localix/left`      | an update of a step given light: the bytes left out of it                                                                                                    |
| `ai.localix/page`      | the `session/resume` result when `replayFrom` was `_ai.localix/page`: the history in the answer                                                              |
| `ai.localix/queue`     | the `session/resume` result when prompts wait: the session's queue                                                                                           |
| `ai.localix/subagent`  | an update made by, or launching, a subagent the harness runs in the session                                                                                  |
| `ai.localix/chat`      | the params of a `session/request_permission` or an `elicitation/create` a subagent asks in a session of its own: the chat it works in                        |
| `ai.localix/session`   | an update of `_ai.localix/session/history` that is a subagent's: the session it is of                                                                        |
| `ai.localix/approvals` | a mode value under which the agent acts without asking                                                                                                       |
| `ai.localix/provider`  | a model of a harness that groups its own models: its group and its own name                                                                                  |
| `ai.localix/terminals` | `clientCapabilities._meta` of a v1 client's `initialize`: it takes a command's output                                                                        |
| `ai.localix/state`     | `clientCapabilities._meta` of a v1 client's `initialize`: it takes each `state_update`                                                                       |
| `ai.localix/everyChat` | an `acp` server the machine's own client serves to every chat here                                                                                           |

`ai.localix/harness` on a session or a list entry is the harness's id and name; on `session/new`
and `session/options` it is the id alone:

```json localix HarnessMeta
{ "id": "claude-acp", "name": "Claude Code" }
```

```json localix HarnessPick
{ "id": "codex-acp" }
```

`ai.localix/turn` is the turn's state (`idle`, `running`, `waiting` on the person, or `unknown`)
and since when, the turn's id (`turnId`: made when it begins, never used again in the run, so its
end names it), who says so (`source`: `harness`, its own report; `daemon`, a turn the daemon ended
because its harness could not go on; `observation` is no longer sent: what a harness does
outside the daemon is not followed) and how sure that is (`confidence`: `authoritative` from the
party that runs the turn, `inferred` from what it left behind). A session with no turn the daemon
runs is `idle`; one its person went on with in the agent's own CLI is opened again from its files
when it is next used ([harnesses.md](harnesses.md#sessionsat)). A waiting turn says what it waits for (`waitingFor`:
`permission`, `input`, or `other` when the harness says only that it waits); an idle session says
why its last turn ended (`stopReason`: `end_turn`, `max_tokens`, `max_turn_requests`, `refusal`,
`cancelled`, `error`). `unknown` is the harness saying it lost sight of its work: the last state
known is no longer current, and it is no end. Silence is never taken for an ended turn, nor a lost
connection, nor a turn waiting on a permission. Each value is open: one a client does not know is
shown as it came.

```json localix ai.localix/turn
{
  "state": "waiting",
  "since": "2026-11-29T12:00:05Z",
  "turnId": "t-5f1c2a9e0b7d4c31",
  "source": "harness",
  "confidence": "authoritative",
  "waitingFor": "permission"
}
```

`ai.localix/origin` is where the session came from: `made`, a client made it through this daemon
(`session/new`); `found`, the daemon found it in its harness's own list, so it was started
elsewhere (in a terminal, another editor or tool); `unknown`, the daemon knew it before it kept
this. It is decided once, when the daemon first gives the session its id, and never changes: a
found session resumed and prompted here stays `found`, and one made here that its harness lists
stays `made`, even when a list read named it before `session/new` was answered. A value a client
does not know reads as `unknown`. A client may group the `found` sessions apart from its own.

```json localix ai.localix/origin
"found"
```

`ai.localix/kind` is what a session is for: `chat`, a person's, or an application's own: `system`, a
question that ends with its connection, and `aside`, a dialog that stays until it is deleted
([System sessions](#system-sessions)). On `session/new` it is asked for, and on the answer it is
said of a session that is no chat:

```json localix ai.localix/kind
"system"
```

`ai.localix/product` is the product a client is, as it says it in `initialize`, and on a list entry the key
of the one that made the session ([Whose a session is](#whose-a-session-is)); an entry nobody claimed has
none:

```json localix ProductMeta
{ "key": "shop-watch", "unclaimed": true }
```

```json localix ProductKey
"shop-watch"
```

`ai.localix/app` is the program of this machine a session is at work in
([`_ai.localix/session/app`](#_ailocalixsessionapp)), absent for one in none:

```json localix ai.localix/app
{ "id": "org.example.editor", "name": "Editor" }
```

`ai.localix/list` is where the list stood when it was read, and the harnesses still being read:

```json localix ai.localix/list
{ "cursor": "Lm2pQ7xR4vNa:12", "partial": true, "pending": ["codex-acp"] }
```

`ai.localix/cursor` is an update's place in its session's stream, `<epoch>:<seq>`. The epoch is
random, one per run of the stream (8 to 32 URL-safe characters); `seq` counts that run's updates
from 1, and 0 is the place before the first. A client keeps the last cursor it folded and gives
it back in `replayFrom` `_ai.localix/after`.

```json localix ai.localix/cursor
"Kq3vX9mT2bLw:42"
```

`ai.localix/at` is when the daemon first saw the update, in milliseconds since the epoch:

```json localix ai.localix/at
1795953600000
```

`ai.localix/place` is the turn an update belongs to and, on what the agent said or did, the
answer. The ids are opaque, given once and the same wherever the update is sent again, so a
client can group a turn's updates however they arrive.

```json localix ai.localix/place
{ "turn": "2", "answer": "3" }
```

`ai.localix/prompt` carries the `idempotencyKey` of the prompt a user message reports:

```json localix ai.localix/prompt
{ "idempotencyKey": "5d0e9a43-1c7b-4f6e-8a21-9b3c2d4e5f60" }
```

`ai.localix/history`, on the `replay_complete` that ends a tail, says where the history before
it is read (`older`, a mark for `_ai.localix/session/history`'s `before`) and whether the daemon
keeps all of it. `older` is absent when nothing older is kept:

```json localix ai.localix/history
{ "older": "Kq3vX9mT2bLw.1.40", "complete": true }
```

`ai.localix/left`, in the `_meta` of a tool call's or a terminal's update, is how many bytes of its
heavy parts were left out:

```json localix ai.localix/left
50000
```

`ai.localix/page`, on the answer of a `session/resume` with `replayFrom` `_ai.localix/page`, is
the history in the answer: each update as the `session/update` params a watcher is sent, oldest
first; the `cursor` the live updates follow; `older` and `complete` as `ai.localix/history` says
them:

```json localix ai.localix/page
{ "from": "after", "updates": [], "cursor": "Kq3vX9mT2bLw:42", "complete": true }
```

`ai.localix/queue`, on the answer of a `session/resume`, is the session's queue, as
`_ai.localix/queue/changed` tells it after:

```json localix ai.localix/queue
{
  "prompts": [
    {
      "key": "5d0e9a43-1c7b-4f6e-8a21-9b3c2d4e5f61",
      "prompt": [
        { "type": "text", "text": "what is wrong here?" },
        { "type": "image", "mimeType": "image/png", "data": "" }
      ],
      "at": 1795953600000,
      "state": "unsure",
      "left": 48213
    }
  ],
  "stands": 1795953000000,
  "held": { "reason": "restarted" }
}
```

A subagent a harness runs in a session of its own is said by ACP's `subagent_update` in the
session that started it, which names the subagent's `sessionId`. The daemon follows that session
from then on: each `session/update` the harness sends in it goes to the watchers of the session
that started it, as it came, under the subagent's own `sessionId` (the one the `subagent_update`
named), in order with the parent's; a subagent that subagent starts is followed the same way, and
its questions are put to those watchers too. A `session_message` between the two (the subagent's task
and its report, sent in both sessions) names the parent by the session id the client knows, not
the harness's own. Nothing in it is learnt as the parent's: its `state_update`
does not end the parent's turn, and its `config_option_update` is not passed on. A client
watching the parent, whose device has `sessions.cancel` there, stops a subagent's work with
`session/cancel` on the subagent's `sessionId` (when its `capabilities` offer `cancel`); the daemon
passes it to the harness and the parent goes on. From anyone else it is ignored. A v1 client gets
these under its `subagents` capability, as `subagent_update` itself ([versions.md](versions.md)).

The daemon keeps in the chat's history what announced a subagent, the subagent's own states and the
messages between the two, among its steps. When the harness's process ends, the daemon says each
subagent still at work `idle` with `stopReason` `error`, in the subagent's own session.

`ai.localix/chat`, in the `_meta` of a question a subagent asks in a session of its own, is the
chat it works in, by the id the client knows; `sessionId` stays the subagent's. A chat's own
question has none:

```json localix ai.localix/chat
"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03"
```

`ai.localix/session`, in the `_meta` of an update of older history, is the subagent's session the
update is of, which a `session/update` says in its `sessionId`. An update of the chat's own has
none:

```json localix ai.localix/session
"9a4e7c21-55d0-4b8e-a1f3-2c6d8e0b7f14"
```

`ai.localix/subagent`, in an update's own `_meta`, marks an update a subagent made (`parent`, the
id of the tool call that launched it), the update that launches one (`launch`, with the
subagent's `name` when the harness says it), its `report`, and whether it runs in the
`background`. Which updates these are, the daemon reads from the harness's definition
(`subagents`), by paths into the update; a path that begins with `_meta` is read in the `_meta`
the harness sent, of which nothing else is passed on. A harness without `subagents` has no
update marked:

```json localix ai.localix/subagent
{ "launch": { "name": "explore" }, "background": true }
```

`ai.localix/approvals` is `false` on a value of a mode option under which the agent runs every
tool without asking (the harness's `unguardedModes`), so a client can warn before choosing it.
It is on each such value of a select the harness marks `mode` (or names `mode` with no
category), wherever the daemon presents a session's options:

```json localix ai.localix/approvals
false
```

`ai.localix/provider` is on each model of a harness that groups its own models by provider: the
group's id and name as the harness gave them, and the model's own name without the group's:

```json localix ai.localix/provider
{ "id": "openai", "name": "OpenAI", "model": "GPT-6.2" }
```

## Errors

Error answers are JSON-RPC errors with ACP's codes; a v1 client gets the same codes.

| Code     | Meaning                                                                                                    |
| -------- | ---------------------------------------------------------------------------------------------------------- |
| `-32600` | not taken now: before `initialize`, a restart refused (`data.reason`), a prompt while restarting           |
| `-32601` | no such method, or one the other side does not offer                                                       |
| `-32602` | params that do not parse, a folder that is not real, a value a select does not offer, a refused files call |
| `-32603` | the daemon or the machine failed (`data.details`), a harness that did not start                            |
| `-32002` | a resource not found: a file, a session the harness no longer has                                          |
| `-32003` | refused for want of a capability (`data`: `AccessRefusal`)                                                 |
| `-32010` | a file changed since the `base` a write gave                                                               |
| `-32011` | git refused the change (`data`: `GitRefusal`)                                                              |
| `-32012` | no connection serves the machine's browser (`data`: `BrowserRefusal`)                                      |
| `-32013` | a task changed since the revision a change gave (`data`: `WorkConflict`)                                   |
| `-32014` | using the computer was refused (`data`: `ComputerRefusal`, its `reason`)                                   |
| `-32015` | a terminal not opened: as many run as may run at once (`data`: `TerminalsFull`)                            |
| `-32022` | `initialize` asked for a version the daemon does not speak (`data.supported`)                              |
| `-32800` | the request was cancelled                                                                                  |

```json localix AccessRefusal
{ "capability": "mcp.local", "reason": "denied" }
```

```json localix BrowserRefusal
{ "reason": "no_browser" }
```

```json localix TerminalsFull
{ "most": 16, "reason": "at most 16 terminals may run at once: close one, then open another" }
```

```json localix GitRefusal
{
  "kind": "would-overwrite",
  "message": "changes in the work tree would be lost: commit, stash or discard them first",
  "paths": ["src/main.ts"]
}
```

## The schema of the extension

`ai.localix.schema.json` has the form of ACP's own schema, so one reader takes both files the same
way. A client in another language can generate its types, method tables and decoders from the
two files together; [the SDK](sdk.md) is that, done for TypeScript.

`x-methods` lists the methods by the side that handles them. `agent` holds what a client calls
and the daemon answers: every method in [Methods of the extension](#methods-of-the-extension), and the
one notification a client sends, `_ai.localix/voice/audio`.
`client` holds what the daemon sends a client: the request `_ai.localix/access/ask` and every
notification in [Notifications of the extension](#notifications-of-the-extension). An entry names
its shapes by reference, `request` and `result` for a request, `notification` for a notification:

```jsonc
"_ai.localix/machine/info": {
  "request": "#/$defs/MachineInfoParams",
  "result": "#/$defs/MachineInfoResult",
  "description": "The machine's system, processor, name and memory, and the daemon's version and uptime."
}
```

Each of those shapes names its side and its method back, so a type can be read without the table:
`MachineInfoParams` has `"x-side": "agent"` and `"x-method": "_ai.localix/machine/info"`. No other
shape has them, and no shape belongs to two methods.

`x-meta` lists each [`_meta` key](#meta-keys) with the places it is put. A place has `on`, where
it is in words; `schema`, the shape of the value; and `in`, the types whose own `_meta` carries
the key there:

```jsonc
"ai.localix/turn": [
  {
    "on": "each session/list entry and the session of _ai.localix/sessions/changed",
    "schema": { "$ref": "#/$defs/TurnMeta" },
    "in": ["SessionInfo", "SessionEntry"]
  }
]
```

A name in `in` is a type of this file if it is there, else of ACP v2 (`SessionInfo` is ACP's,
`SessionEntry` the extension's); no name is in both. A name may be a union, and then each of its
variants carries the key. A key a client writes has a place of its own: `ai.localix/harness` is
read on `NewSessionResponse`, `SessionInfo` and the rest, and written on `NewSessionRequest` and
`SessionOptionsRequest`.

`x-errors` gives each error code the daemon adds `data` to (`-32003`, `-32011`, `-32012`) its
message and the shape of that `data` ([Errors](#errors)).

`cargo test -p localixd-contracts --test schema_form` holds this form, and
`--test schema` holds the daemon's own types to the file both ways.

## Where the contract and the daemon differ

Every method, notification and `_meta` key of `ai.localix.schema.json`, and every ACP v2 piece
`crates/contracts/src/protocol/` marks done, is what the core serves. What ACP leaves to an agent
and the daemon does not take up yet:

- The unstable methods and capabilities the tables call unstable (`session/fork`,
  `session/archive`, `session/status` and the like): `-32601`,
  never advertised.
