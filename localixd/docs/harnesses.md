# Harnesses

A harness is an ACP agent the daemon runs on the person's behalf: Claude Code's adapter, Codex's,
or any other program that speaks ACP v1 or v2 on stdio. The daemon has none of its own. Every
harness is data the person gave: an agent added from the ACP registry, an entry of
`~/.localixd/harnesses.toml`, or a registry agent found already installed on PATH. No crate of the
daemon names a harness, so adding one never changes the daemon or a client (D1 in `AGENTS.md`).

A person adding agents and an author whose agent should run behind localixd both start here. Clients
see a harness only as an id, a name and an icon
([protocol.md](protocol.md#_ailocalixharnesseslist)).

## Where harnesses come from

| Source       | How it gets there                                                                                                                                                                      | `source` in the list |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| the registry | `localixd harness add <id>`, recorded in `harnesses.installed.json`                                                                                                                    | `installed`          |
| this machine | a registry agent already on PATH, found at start from `registry.cache.json`, with no download and no network; an adapter the daemon installed for an agent on PATH (below) is found so | `detected`           |
| the person   | an entry of `harnesses.toml`                                                                                                                                                           | `config`             |

The registry the daemon reads also holds a few entries of its own, in the registry's form
(`crates/registry/data/extra.json`): agents submitted to the registry and not listed by it yet
(today `localix-cli`). Each is added after the registry's entries when the fetched registry has
no entry of its id, so it is listed, added and checked against its SHA-256 like any other, and
the registry's own entry replaces it once the registry takes it. A build already on PATH under the
command one of these entries names (`llx`) is found by that name alone, for that entry's id. For
any other command, the registry's own entry of the same id included, a name under four characters,
or one plain word outside its maker's folder, is not taken as an agent, since it could be any
program's (the daemon starts what it finds, to learn what it offers).

A program that runs whatever its arguments name is not taken as an agent either, by whichever way
the registry gives it (a build, an npm or a Python package) and whatever version its name carries
(`python3.12`), a compiler named by what it builds for included (`x86_64-linux-gnu-gcc-13`): an
interpreter or a shell, a package manager, a launcher. Nor is a command that
leads to one, nor anything in a folder only the system writes to, whatever its name (`/usr/bin` and
its like on macOS, the `Windows` folder on Windows; on Linux a package manager puts agents there
too). The registry's environment for an agent found on PATH is passed without the variables that
make a program load code (`NODE_OPTIONS`, `LD_*`, `PATH`). All three are one list of data,
`crates/registry/data/general.json`. It names the common programs and cannot name them all: a
launcher it does not know, installed under a name an entry gives, is still taken. An agent left out
so is added with `localixd harness add <id>` or an entry of `harnesses.toml`, which are the
person's own choice and not held to the list; `[harnesses] learn = false` in `daemon.toml` starts
no agent before it is used.

On Windows a command on PATH is a file with one of the extensions `PATHEXT` names that the system
starts (`.exe`, `.com`, `.cmd`, `.bat`), found by its name without it, as a shell finds one: an
agent installed with npm is the `.cmd` shim npm writes beside its `node_modules`, and is found
through it as through npm's link on Unix. The shim is run as the Node.js script it names (the
`node.exe` beside it, else `node` on PATH), with no command interpreter between; any other batch
file is run by `cmd.exe /d /s /c` with each argument quoted and every character the interpreter
reads as its own escaped, so no argument is ever a command.

The three are merged by id in that order: an installed harness, then one detected, then the
person's entry, each later one over the earlier. A harness that is none of these is unknown, and a
client that asks for it is refused (`-32602`, `no such harness`).

## Adapters installed on their own

Some registry agents are an ACP adapter for an agent the person installs on their own: the
adapter is a separate download, so having the agent does not make the adapter found. The daemon
knows which from one list of data (`crates/registry/data/adapters.json`: today `claude-acp` for
`claude`, `codex-acp` for `codex`, `amp-acp` for `amp`, `pi-acp` for `pi`). Each check of the harnesses (below) first:

1. fetches the registry when none is kept (a fresh `~/.localixd`), when a client asked for the
   refresh, or when the kept one is over an hour old as the check reads it; it is never fetched on
   a timer;
2. for each adapter whose agent's command is on PATH, runs
   `npm install --global <package>@<the registry's version>`, as the adapter's own instructions
   install it: when it is not a harness yet, and when the npm package its command runs from is of
   another version than the registry's (an upgrade). Where npm's global folder cannot be written,
   it installs into `~/.localixd/npm`;
3. checks the harnesses and tells every client what changed (`_ai.localix/harnesses/changed`).

An adapter runs the agent the person installed and signed in to when there is one. The list
gives each adapter `bind`, the variable that names the agent's command as found on PATH
(`CLAUDE_CODE_EXECUTABLE` for `claude-acp`, `CODEX_PATH` for `codex-acp`), as its `bind`
(below) unless its definition binds its own. An adapter also carries a copy of its agent, a build
per platform npm installs beside it, and the list says how to run that copy as the agent's
command (`own`, the arguments after the adapter's own command: `--cli` for `claude-acp`, `cli`
for `codex-acp`). So an added adapter can run: with the agent's command found it is bound to it,
now or at any later check; without, it runs its own copy, unbound, and reads `ready`. Each
signs in on whichever runs: `claude-acp`'s terminal sign-ins run the adapter itself
(`claude-acp --cli auth login`), and `codex-acp`'s `codex-login` runs its terminal with `login`.
npm on Android installs no build (Node names the system `android`), so there no adapter is given
`own`: one that binds its agent requires the agent's command and reads `missing` without it, with
the agent's own install page (`url` in the list, the vendor's) for a client to link to. The
daemon learns which by the system it runs on, and asks nothing for it.

The agent's own command is also each adapter's `terminal` unless its definition names one, so a
client can open the agent's own interactive program in a terminal of the daemon's
([terminals](terminals.md)); an adapter running its own copy opens that copy instead (its
command with `own` after it). `codex-acp`'s plan usage is asked of `codex app-server`, so it is
known only with the person's `codex` found.

npm is the person's own; with none on PATH, the daemon downloads the newest long-term-support
Node.js from `https://nodejs.org/dist` (or `LOCALIXD_NODE_DIST`), checks it against the release's
`SHASUMS256.txt`, and keeps it in `~/.localixd/node`. `~/.localixd/npm/bin` and
`~/.localixd/node/bin` end the daemon's PATH, so the person's own Node.js always comes first.

Every step is told to clients as it moves (`_ai.localix/harnesses/preparing`, in the
[protocol](protocol.md)): the registry's first fetch, the Node.js download, each adapter, each
`waiting`, `running`, `done` or `failed` with why, and what it has downloaded while it runs. A
client that connects midway reads it in `harnesses/list`. A check with nothing to install says
nothing. A failure is also said in the log (`adapter.not_installed`, `adapters.no_npm`) and changes
nothing else. `daemon.toml` turns the installs off:

```toml daemon
[harnesses]
adapters = false
```

## When the harnesses are checked again

There is no timer. The harnesses are checked as the daemon starts, when a client asks
(`_ai.localix/harnesses/refresh`), when the first client starts listening (what was installed
while nobody listened is found then), and, while a client listens, when something changes in a
folder of the daemon's PATH or where a harness was installed (an agent installed with npm, brew or
a script lands in one), a tenth of a second after the last change. One check runs at a time; a
change heard during one makes one more. The version each command prints is kept by its file (its
path, inode, size and modification time), so a check runs only the commands whose file changed.
An agent installed while a client listens is found by the check its change starts, and its
adapter, when it needs one, is installed by that same check.

## Adding one from the registry

```sh
localixd harness available            # every agent the registry lists, and how each would run here
localixd harness add claude-acp       # one agent, checked against its digest
localixd harness check claude-acp     # start it once, make a session, close it
localixd harness add claude-acp --force   # take the registry's newer version
localixd harness remove claude-acp    # the harness and its download, or a client's whole entry of harnesses.toml
localixd harnesses --json             # every harness and whether it can run here
```

The registry is read from `https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`,
or `LOCALIXD_REGISTRY_URL`, and kept as `registry.cache.json`; it is fetched when a check of the
harnesses finds none kept or one over an hour old, and when a command or a client asks. `harness add` runs nothing it has not checked against a digest:

| The registry gives          | What `harness add` does                                                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a build for this machine    | downloads it, checks its SHA-256 against the registry's, unpacks it into `~/.localixd/agents/<id>/<version>/` with nothing allowed outside, and runs that build with the registry's arguments and environment |
| an npm package              | downloads the tarball, checks it against the SHA-512 integrity npm gives for that version, and runs it as `node <its script>` with the person's own `node` (refused without `node` on PATH)                   |
| only a Python package (uvx) | refuses: uvx resolves dependencies at run time against ranges no one pinned a hash for                                                                                                                        |

Nothing runs through `npx` or `uvx`. When an npm package declares dependencies it does not
bundle, `harness add` installs them beside it with the person's own `npm` (`npm install
--ignore-scripts --omit=dev`, from the same registry, in a work folder): npm checks each tarball
against its integrity, no install script runs, and the `package-lock.json` it writes stays in the
package's folder as the record of what was installed. Without `npm` such a package is refused,
and a dependency npm refuses leaves nothing installed. The person's `npm_config_*` settings reach
that npm.

A package that ships a program names one package per platform among those dependencies, and the
one for this machine is nearly all of the download. npm says nothing of its bytes, so the daemon
downloads that one itself: npm first writes its lock (`npm install --package-lock-only`), the
daemon takes from it the packages made for this system and processor alone, downloads each against
the SHA-512 the lock gives, and hands them to npm's own cache (`npm cache add`). npm then installs
by the lock as ever, and checks what it takes from the cache against the same digest. An adapter
installed globally goes the same way. When that download fails (a registry that needs the person's
own npm sign-in), npm downloads the package itself and its bytes are not counted.

`LOCALIXD_NPM_REGISTRY` reads npm packages from another registry, whose tarballs must be under
it. A build for glibc is never taken on a musl machine.

A harness added this way takes the registry's id, name, description (cut at 400 characters),
icon, and the variables the registry sets for it. Of the daemon's own environment it sees only the
base set until the person passes it more (below).
Most adapters drive a CLI the person installed and signed in to; it is found on the PATH of the
shell `serve` was started from.

A client does the same over ACP, so a person never has to open a terminal for it:
`_ai.localix/harnesses/available` lists the registry's agents, `harnesses/add` installs one (its
step told to every client as it runs) and `harnesses/remove` takes one away, each with
`daemon.update`. A client adds an agent the registry does not list the same way, by its command
(`harnesses/add` with `command`), which takes `mcp.local` too, as it names a program to run on
this machine: the daemon writes it into `harnesses.toml` as a whole entry
(below), and `harnesses/remove` takes such an entry out again. The list marks what
`harnesses/remove` may take away (`removable`). A harness signs in through the daemon too: its `authMethods` are in the list
once it has been started, and a client calls ACP's `auth/login`, `auth/status` and `providers/*`
naming it, with `agents.login` ([the protocol](protocol.md#signing-a-harness-in)). A harness
that signs in in a terminal lists that method with the command to run on this machine (its own
program and the method's arguments, with the variables its definition sets); one with no browser
of its own asks the client that called `auth/login` for a link and a code. The daemon keeps no
credential: the harness keeps its own sign-in, as it does when it runs alone.

## `harnesses.toml`

The file is the person's own. An entry is one of three things: a whole definition of an agent, a
change to a harness from another source (`extends`), or `disabled = true`. Unknown keys are
errors, so a typo is reported, and one id has at most one entry.

A client may write a whole definition here too, when the person adds an agent by its command
from it (`_ai.localix/harnesses/add` with `command`, in the [protocol](protocol.md)), and take one
out (`harnesses/remove`). The daemon edits the file in place: the new entry goes after the others,
a removed one takes only its own comments, and every other byte stays as the person wrote it. An
edit that could not keep the text is refused rather than the file written afresh. Its entry names
the command as the one it `requires`, so a command not found on PATH reads `missing`:

```toml harnesses
[[harness]]
id = "my-agent"
name = "My agent"
argv = ["my-agent", "--acp"]
env = { MY_AGENT_MODE = "acp" }
requires = [{ command = "my-agent" }]
```

An `extends` or `disabled` entry is never the daemon's to write or remove.

```toml harnesses
default = "claude-acp" # where a session starts when the client names no harness

[[harness]] # a whole definition
id = "my-agent"
name = "My agent"
argv = ["my-agent", "--acp"]

[[harness]] # a change to a harness the person added
id = "claude-acp"
extends = "claude-acp"
passEnv = ["ANTHROPIC_*", "CLAUDE_*"]
bind = { CLAUDE_CODE_EXECUTABLE = "claude" } # the absolute path of `claude` on PATH
unguardedModes = ["bypassPermissions"] # its modes that run every tool without asking
sessionsAt = { env = "CLAUDE_CONFIG_DIR", home = "~/.claude", under = "projects" }

[[harness]] # hidden
id = "codex-acp"
disabled = true
```

### Every key

| Key              | Takes                                                                                                     | What it does                                                                                                                                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`             | lowercase letters, digits and dashes, starting with a letter                                              | the harness's id, opaque to clients                                                                                                                                                                           |
| `name`           | 1 to 80 characters                                                                                        | what a person reads                                                                                                                                                                                           |
| `description`    | at most 400 characters                                                                                    | a line about it                                                                                                                                                                                               |
| `icon`           | a standalone SVG, at most 16 KiB                                                                          | drawn beside the name, in `currentColor` at 16x16                                                                                                                                                             |
| `argv`           | at least one argument; the first an absolute path or a bare name looked up on PATH, never a relative path | the literal command, never run through a shell                                                                                                                                                                |
| `terminal`       | as `argv`                                                                                                 | its own interactive command, run in a terminal a client opens ([terminals](terminals.md))                                                                                                                     |
| `env`            | a table of `NAME = "value"`, names `[A-Z_][A-Z0-9_]*`                                                     | variables set for it                                                                                                                                                                                          |
| `passEnv`        | names, or prefixes ending in `*` (`MY_AGENT_*`)                                                           | variables of the daemon's environment it may see beyond the base set                                                                                                                                          |
| `bind`           | a table of `NAME = "command"`                                                                             | each variable gets the absolute path of that command as found on PATH                                                                                                                                         |
| `own`            | a list of strings                                                                                         | the arguments after `argv` that run the agent's program the harness carries: where a command `bind` names is not found it runs unbound, on that copy, and that is its terminal; without `own` it is `missing` |
| `requires`       | a list of tables (below)                                                                                  | the commands it needs; decides `missing` and `outdated`                                                                                                                                                       |
| `covers`         | a list of registry ids                                                                                    | an agent found on PATH under one of them is this harness, not a second one                                                                                                                                    |
| `limits`         | a table (below)                                                                                           | where its plan usage sits: in the `_meta` it sends, or in its own program's answer                                                                                                                            |
| `subagents`      | a table (below)                                                                                           | how it marks its subagents' work                                                                                                                                                                              |
| `signIn`         | 1 to 8 tables (below)                                                                                     | how its terminal sign-in methods sign in, and those it declares                                                                                                                                               |
| `unguardedModes` | at most 50 values of its `mode` option                                                                    | the modes in which it runs every tool without asking                                                                                                                                                          |
| `sessionsAt`     | a table (below)                                                                                           | where it keeps its sessions on disk                                                                                                                                                                           |
| `extends`        | the id of any harness the person has: one added, one found on PATH, or another entry                      | makes the entry a change: each key it sets replaces the base's, `env` is merged over the base's                                                                                                               |
| `disabled`       | `true`                                                                                                    | with `id` alone: hides that harness                                                                                                                                                                           |

Top level, `default` names the harness a session starts in when `session/new` names none.

The base environment every harness gets is `PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`,
`LC_*`, `TMPDIR`, `TERM`, `BROWSER`, `XDG_*`, the proxy variables (`HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY`
and their lower-case forms) and `SSL_CERT_FILE`, `SSL_CERT_DIR`, `NODE_EXTRA_CA_CERTS`. Nothing
else reaches a harness unless `passEnv` names it, so a harness someone added does not see another
vendor's keys.

A whole definition with every key but `limits` and `subagents`:

```toml harnesses
[[harness]]
id = "my-agent"
name = "My agent"
description = "An agent that speaks ACP on stdio."
icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="currentColor"/></svg>'
argv = ["my-agent", "--acp", "--quiet"]
env = { MY_AGENT_LOG = "warn" }
passEnv = ["MY_AGENT_*", "OPENROUTER_API_KEY"]
bind = { MY_AGENT_GIT = "git" }
covers = ["my-agent-acp"]
unguardedModes = ["yolo"]
sessionsAt = { env = "MY_AGENT_HOME", home = "~/.my-agent", under = "sessions" }

[[harness.requires]]
command = "my-agent"
versionArgs = ["--version"]
tested = "1.4.0"
install = "npm install -g my-agent"
upgrade = "npm install -g my-agent@latest"
url = "https://example.com/my-agent"
```

### `requires`, states and versions

Each `requires` entry names a command (a bare name or an absolute path) and, optionally, the
arguments that print its version (`--version` when absent), the version it was tested with
(`major.minor.patch`), lines to install and upgrade it, and an `https://` page. The daemon only
shows the lines; it never runs them. A harness's `state`:

| State         | When                                                                                                        |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| `ready`       | it runs                                                                                                     |
| `outdated`    | it runs, but a required command is older than `tested`                                                      |
| `missing`     | a required command is not found; a session asked of it is `-32602` with `data.missing` and the install line |
| `unsupported` | it answered `initialize` with an ACP version other than 1 or 2                                              |

`_ai.localix/harnesses/refresh` (or `localixd harnesses`) checks again; nothing checks on a timer.

### `limits`: usage from the harness

A harness's usage is what the harness itself says: in the `_meta` of its session updates and
answers while it works, or in the answer of its own program asked over stdio. The daemon reads no
credential, keychain, auth file or provider endpoint to learn it (S8). `limits` says where the
harness's word on its plan windows sits:

| Key        | What                                                                                                     |
| ---------- | -------------------------------------------------------------------------------------------------------- |
| `at`       | the path to that word: from the update, beginning with `_meta`; with `ask`, beginning with `result`      |
| `window`   | inside it, the path to the one window's name (the word speaks of one window)                             |
| `each`     | inside it, the path to an object keyed by window names, each value a window's word (instead of `window`) |
| `used`     | inside a window's word, the path to how much is used                                                     |
| `usedOf`   | `1` when `used` is a fraction, `100` when it is a percent                                                |
| `resets`   | inside a window's word, the path to when the window resets (optional)                                    |
| `resetsIn` | `seconds` or `milliseconds` since the epoch                                                              |
| `windows`  | the harness's window names mapped to the daemon's: an `id` (`[a-z][a-z0-9_]*`) and a `label`             |
| `ask`      | the harness's own program to ask (optional, below)                                                       |

Exactly one of `window` and `each` is given. A name not in `windows` is not read (an `each`
object's other keys, such as credits, are passed over).

The adapters of Claude Code and Codex have their `limits` built in (from
`crates/registry/data/adapters.json`, given to the installed or found harness of that id when its
definition has none); an entry in `harnesses.toml` that `extends` one changes them, one that
defines the id anew replaces them. Claude Code's adapter, for one, sends its rate-limit events in
`_meta`, every window's percent inside `unifiedWindows`:

```toml harnesses
[[harness]]
id = "claude-acp"
extends = "claude-acp"

[harness.limits]
at = ["_meta", "_claude/rateLimit"]
each = ["unifiedWindows"]
used = ["utilization"]
usedOf = 1
resets = ["resetsAt"]
resetsIn = "seconds"
windows = { five_hour = { id = "five_hour", label = "5-hour" }, seven_day = { id = "weekly", label = "Weekly" } }
```

So an update whose `_meta` holds `"_claude/rateLimit": {"rateLimitType": "seven_day",
"unifiedWindows": {"seven_day": {"utilization": 0.69, "resetsAt": 1796670000}}}` reads as the
window `weekly`, 69 % used, resetting at that moment. A word that names its one window at a path
(`{"kind": "five_hour", "used": 42}`) takes `window = ["kind"]` instead of `each`.

#### `ask`: the harness's own program

A harness whose adapter passes no figures on may have a program of its own that answers them over
stdio, signed in as the person already is. `ask` names it and what to say:

| Key       | What                                                                                                                                          |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `command` | its literal argv: an absolute path or a bare command looked up on PATH, never a shell                                                         |
| `calls`   | 1 to 8 JSON-RPC messages, in order: a `method`, its `params` (a table), and `notification = true` for one not answered; the last is a request |

The daemon starts the program in a process group of its own with the base environment alone, writes
each message on its own line (requests numbered from 1 by their place), waits for each request's
answer before the next, and reads the last answer's `result` with the paths above (`at` begins with
`result`). Lines are bounded (1 MiB each, 256 before the answer) and the whole ask has 20 seconds;
then the program's group is stopped. Nothing else it says is kept or passed on. Codex's is built
in so:

```toml harnesses
[[harness]]
id = "codex-acp"
extends = "codex-acp"

[harness.limits]
at = ["result"]
each = ["rateLimits"]
used = ["usedPercent"]
usedOf = 100
resets = ["resetsAt"]
resetsIn = "seconds"
windows = { primary = { id = "five_hour", label = "5-hour" }, secondary = { id = "weekly", label = "Weekly" } }

[harness.limits.ask]
command = ["codex", "app-server"]
calls = [
  { method = "initialize", params = { clientInfo = { name = "localixd", version = "0" } } },
  { method = "initialized", notification = true },
  { method = "account/rateLimits/read" },
]
```

A program is asked only when a client wants the figure, never on a timer: on
`_ai.localix/usage/refresh`, and on `usage/list` or `usage/watch` when the figure is missing, past
a reset or older than five minutes, one ask at a time per harness. The call is answered at once
with what the daemon holds; watchers hear the answer when it comes.

Clients read usage with `_ai.localix/usage/list` and `usage/watch`. What a harness last said is
kept in `daemon.db` and listed at once after a restart, with its age. A harness without `limits`
has no usage (`unavailable`, `not-supported`). An agent author who wants usage shown only has to
put it in `_meta` somewhere stable, or answer it from a program, and document the path.

### `subagents`

How a harness that runs subagents inside its session marks their work, as paths into a
`session/update`'s `update`: `parent` (where the id of the launching tool call is), `launch` (a
tool call that launches one: `field` and the values `is` it takes, and where its `name` is),
`report` (a call that hands a report back: `field`, `is`, and where the `text` is) and
`background` (a launch that went on in the background: `field`, `is`).

```toml harnesses
[[harness]]
id = "my-agent"
name = "My agent"
argv = ["my-agent", "--acp"]

[harness.subagents]
parent = ["_meta", "myAgent", "parentToolCallId"]
launch = { field = ["rawInput", "tool"], is = ["spawn_agent"], name = ["rawInput", "agent"] }
report = { field = ["rawInput", "tool"], is = ["agent_report"], text = ["rawInput", "report"] }
background = { field = ["rawOutput", "status"], is = ["running_in_background"] }
```

Each update these rules match carries `ai.localix/subagent` in its own `_meta`
([protocol.md](protocol.md#_meta-keys)); `unguardedModes` puts `ai.localix/approvals: false` on
those values of the harness's `mode` option wherever the daemon presents a session's options.

### `sessionsAt`

Where the harness keeps its sessions: the folder the variable `env` names when it is set, else
`home` (`~` is the person's home), then `under` inside it. Built-in adapters in
`crates/registry/data/adapters.json` declare theirs. The daemon never follows that folder and
lists none of the sessions in it ([protocol.md](protocol.md#the-list)): it looks there only for
the file of a session it made, by the harness's id in the file's name (at most six folders down),
once its own work in that session has been quiet for three seconds, and keeps that file's print.
Before such a session is used again (a client opens it, a prompt is put to it), the file is
printed again: the same, and the daemon serves what it kept and the harness goes on from what it
holds; changed (the person went on with it in the agent's own CLI), and the session is closed in
the harness and opened again from its file, its history replayed. A harness without `sessionsAt`
has each idle session opened again from its files, its history replayed, every time it is used
after it was left.

### `signIn`: how a terminal sign-in ends

A harness that signs in in a terminal lists the method itself; how its program ends, and which
change to it signs in another way, it does not say. Each table names one terminal method
(`method`, its id) and says it:

- `flow`: how the method as the harness gives it ends: `browser` (a page whose sign-in returns
  to this machine's loopback, so only a browser on this machine finishes it), `device` (a code
  the program shows, typed on a page on any device), `paste` (a page on any device gives a code
  pasted back into the program) or `key` (a credential typed into the program).
- `variants`: 1 to 4 other ways it signs in, each a `flow` and a literal change to the program:
  `args` (1 to 16) after the method's own, `env` set over its variables. `since` is the least
  version of the harness's command (its `requires`' version found) known to take it: a version
  found lower, or none found, leaves that variant out and the method runs as given.
- `name` and `args`: a terminal method the harness does not list, by that name: the harness's
  `terminal` command with these arguments. Without `name`, `args` is refused.

Each flow is named once in a table. Clients are told the flows alone, never an argument or a
variable, and ask for one by name; with none named the daemon chooses by where the client is: a
client on this machine gets `browser`, one on any other device `device`, else `paste`, and
either the method as given when nothing it prefers is declared
([protocol](protocol.md#signing-a-harness-in)).

```toml harnesses
[[harness]]
id = "my-agent"
extends = "my-agent"
[[harness.signIn]]
method = "my-agent-login"
flow = "browser"
variants = [{ flow = "device", args = ["--device-code"] }]
```

The registry's agents come with what their installed programs' own `--help` says, checked there
without signing in (`crates/registry/data/sign_in.json`): GitHub Copilot's `copilot-login` by a
device code (`copilot login --device-code`) or the browser (`--web-flow`), and Codex's
`codex login`, which its adapter does not list, declared as `codex-login`, by a device code
(`--device-auth`). An entry of `harnesses.toml` that says `signIn` replaces them.

### Icons

A harness's icon is checked before it is kept (S5): a standalone SVG with no script, no style, no
foreign object, no event attribute, no `href` or `url()` to anything but a `#fragment`, at most
16 KiB. An icon that fails is dropped, never the harness. An added harness takes the registry's
icon. Clients draw it as an image, in `currentColor`.

## What each agent offers, learned before any session

A client's model menu lists every agent with its models from the start, not only the one a session
runs in. After each check of the harnesses (above), the daemon takes each harness that can run
here whose options it has not learned, or learned of another version of it, two at a time: it
starts its process and, when the harness advertises `session.options` (the ACP adapters of
Claude Code and Codex do), asks it once what a new session would start with. The answer (its
models, modes, reasoning levels, switches and slash commands) is kept in `daemon.db` with the
version it was learned at and a stamp of the files it runs (the adapter, and the agent it is
pointed at), so the next run asks nothing until one of them is upgraded. Every
picker (`session/new`, `session/options`, a session with no turn yet) then lists that agent's
models, and a session with no turn yet is sent its picker again (`config_option_update`) as each
answer comes, so a menu already drawn fills in. The agent's own modes and switches are read with
`session/options` and the agent named in `_meta` `ai.localix/harness`, without a session.

- It is asked again as a person looks at it, never on a timer: when a client refreshes the
  harnesses (a model picker opened) or shows a new chat. An agent that runs is asked at once (it
  answers in a moment; not twice within five seconds), one that must be started for it, or has no
  `session.options`, when its last word is ten minutes old; after a sign-in, at once. Models that
  changed (a provider added one, another account signed in) are told to every client as
  `_ai.localix/harnesses/changed`, which asks `session/options` again. What an open session says
  of its own options is the list of the moment it was made, and changes nothing here.
- It is asked in an empty folder of the daemon's, `localixd/learn` in your cache folder
  (`~/Library/Caches` on macOS, `$XDG_CACHE_HOME` or `~/.cache` elsewhere), never in your home:
  an agent may look through its folder as a session starts, and in an empty one it reads nothing
  of yours, so the system never asks for your photos or music because of it, and no project's
  settings or hooks take part. `session/options` makes no session and keeps nothing of the
  question in the agent's history; an agent may still run its own start hooks (Claude Code's
  `SessionStart`) for it.
- A harness that does not advertise `session.options` is asked by a trial session: a
  `session/new` in that empty folder, never listed or shown, closed once answered (or ended with the
  process learning started). Its answer is the only place such an agent says its models. A trial
  that fails or names no models is kept in `daemon.db` with the agent's version and command, so it
  is not started for this again until either changes; its first session still teaches them.
- One that does not answer within two minutes, fails or does not start is not asked again until
  its version changes; the log says `harness.learned`, `harness.not_learned` or
  `harness.learned_by_trial`.
- A process started only to learn is stopped as soon as its learning ends
  (`harness.learned_stopped`). One a client warmed meanwhile for a new chat
  (`session/options`), or that a session or another request uses, keeps running under the idle
  rule (below).
- `daemon.toml` turns it off; then each agent is learned at its first session:

```toml daemon
[harnesses]
learn = false
```

## How a harness runs

- The daemon starts a harness when a session needs it, or when a client asks `session/options`
  for a new chat in it, with `argv` as given and the environment above. The harness leads a
  process group of its own and is stopped as a group with everything it started. The daemon
  offers it no file system and no terminal of a client.
- A start Linux calls busy (ETXTBSY: a program written a moment ago, while the daemon starts
  another process) is tried again up to three times within 200 ms. A harness that crashes is
  restarted with a cooldown.
- After ten idle minutes (`[harnesses] idle_minutes` in `daemon.toml`,
  [running.md](running.md#running-it)) it is stopped: SIGTERM to the group, then SIGKILL to what
  is left once the harness has ended, or 3 s later if it has not. A daemon killed with SIGKILL leaves the groups
  it started to the next one on the same folder, which stops them (`harness-groups/` in the
  daemon's folder).
- An agent upgraded while it runs (its adapter, or the program the adapter runs) gives way to
  the new build as soon as nothing works in it: no turn, question or request (`harness.replaced`
  in the log). A chat only open does not hold it, and goes on in the new process at its next use
  (a prompt, or an option set). The same build put in again is no upgrade.
- Every wait on a harness but a turn has a deadline, and a message from a harness is at most
  64 MiB.

### What the daemon asks of an agent

The daemon is a v2 client of each harness. To run well behind it, an agent:

- answers `initialize` with `protocolVersion` 2, or 1 (then the daemon speaks to it through its
  translator);
- serves `session/new`, `session/prompt` and `session/cancel`, and if it can, `session/list`,
  `session/resume` (or v1's `session/load`) and `session/close`;
- offers its models as a select config option of category `model` (or with `configId` `model`
  and no category); the daemon folds it into its own model select, each value prefixed with the
  harness id;
- reports its turn with `state_update` (v2) or answers the prompt with its stop reason (v1);
- asks permission with `session/request_permission`, which the daemon puts to the clients;
- keeps a session once it has a message, so `session/resume` finds it later;
- reads a session's history back without opening the session, if it can: it says
  `"_meta": { "sessionRead": { "supported": true } }` in its `initialize` answer and serves
  `_session/read` (`sessionId`, `cwd`, `replayFrom` `{"type": "start"}`), which sends the updates a
  replay would and then answers. A chat is then shown before the agent's program has started.

A harness that asks the client for files or a terminal (`fs/*`, `terminal/*`) is answered
`-32601`. A read of `session/list` answered `-32601` is not asked again while the harness is
launched the same way.

### v1 harnesses

The daemon asks every harness for version 2. One that answers 1 is driven through the translator
(`crates/acp1`), one per connection; one that answers anything else is not started and reads
`unsupported`. A v1 harness loses what v1 cannot say: state and replay updates, idempotent
prompts (the key never reaches it), structured diffs, display terminals, boolean options for a
client that cannot show them, and the client capabilities (the daemon's `initialize` carries none
it would gate on). A v1 harness without `loadSession` cannot be opened with a replay, and one
without `session/list` is not listed. [versions.md](versions.md) has the full mapping.

## Your own harness, end to end

```sh
localixd harnesses                         # is it there, and can it run?
localixd harness check my-agent            # start it, make a session, close it
```

Then from any client, `session/new` with `_meta` `{"ai.localix/harness": {"id": "my-agent"}}`, or
pick one of its models from the select of an empty session.
[quickstart.md](quickstart.md#add-your-own-harness) has the short version.
