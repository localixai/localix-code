# Running localixd

Installing the daemon, running it, where it keeps its files and what its log holds, and every
command. Adding agents is in [harnesses.md](harnesses.md), letting other devices in is in
[devices.md](devices.md), and reaching the machine from another device through the relay is in
[link.md](link.md).

## Install

```sh
curl -fsSL https://dl.localix.ai/install.sh | sh
```

That one line is the whole set-up: after installing, it starts the daemon with `localixd serve
--detach`, which returns once the daemon answers (one already running is kept) and says
"running" only then, and, unless the computer is signed in already, runs `localixd login`: on a
desktop it opens the sign-in page in the browser, elsewhere it prints a code to type on any device.
With `--enroll-key=<key>` (or `LOCALIXD_ENROLL_KEY`), the key Add Machine makes on a device of the
account, a computer that admits by the log joins the account's devices at once; one that admits
by account (the default) needs no key: signed in is connected. It ends by saying that remote
access is off and that `localixd remote on` turns it on: until then the account's other devices
see this computer in their list, as off, and cannot reach it. With `--remote` (or
`LOCALIXD_REMOTE=1`) the line turns it on itself, before the sign-in. `--no-login` (or `LOCALIXD_NO_LOGIN=1`) installs
and stops there, for `localixd login` and `localixd serve` by hand.

To build it yourself instead, see the [README](https://github.com/localixai/localix-code/blob/main/localixd/README.md#building-from-source). The daemon is one static executable for macOS and
Linux, arm64 and x86_64, on glibc or musl; Android runs the Linux one.

With Node 18 or newer, `npx localixd <command>` runs it and `npm i -g localixd` installs it.
The package `localixd` is a small launcher; npm adds the one platform package that fits
(`@localix-ai/localixd-<os>-<arch>`), which holds the release's signed executable, and runs no
install script. On Android, where Node names the system `android` (Termux's Node, also when a
distribution under proot runs it), the Linux package fits and the launcher runs it.

`install.sh` is POSIX sh with no sudo; it needs `curl` or `wget`, `gzip` and `ssh-keygen`. It
installs for the user who runs it, so it refuses root, except on Android: a distribution under
proot runs as a root that is only the app's own user. It reads `https://dl.localix.ai/localixd/latest` for the version (or takes `--version=<version>`,
`LOCALIXD_VERSION`), downloads that version's `SHA256SUMS` and `SHA256SUMS.sig` and checks the
signature against the release key written in the script (`ssh-keygen -Y verify`, namespace
`localixd-release`). It then downloads this system's `localixd-<version>-<os>-<arch>.gz`, checks
it against `SHA256SUMS`, unpacks it and runs it (`--version` must say that version), and refuses
on any mismatch with nothing installed. The executable goes to
`~/.localixd/bin/localixd-<version>`; the one in use before is kept for a rollback and older ones
are removed; `~/.local/bin/localixd` links to the new one. The same version installed again, its
file the same, leaves the file and the link as they are, so a `serve` running from it keeps
running. A new version is not started by the install itself: a `serve` already running sees its
program replaced and retires once no turn is in flight and no terminal's program runs; then it runs
the new version itself, or the next `acp` starts it (below). `LOCALIXD_RELEASE_URL` reads releases
from elsewhere (`https://`, or a `file://` mirror, as `scripts/install-test` does).

### On Android, in Termux

The same line in Termux sets up a Linux for localixd and the agents, which are built for Linux and not
for Android. It asks nothing, needs no root and leaves alone any other distribution the person has:

1. `proot-distro`, Termux's own, where it is missing;
2. an Ubuntu named `localix`, from Docker's official `buildpack-deps:24.04-scm` (Ubuntu 24.04 with Git,
   curl and OpenSSH in it, so no package is installed under proot, where that is slow);
3. Node.js in it, nodejs.org's archive checked against the SHA-256 the script holds;
4. localixd in it, by this same script, its signature checked as anywhere;
5. a command `localixd` in Termux (`$PREFIX/bin/localixd`), which runs the one inside.

`localixd serve --detach` there keeps the daemon in a proot of its own in the background, under
Termux's wake lock, and returns once it listens; its log is `~/.localixd.log` in Termux,
moved aside past 5 MB as it is started. Android ends background programs when it wants the memory,
so each new Termux session starts the daemon when it is not running (`$PREFIX/etc/profile.d/localixd.sh`). The sign-in opens in the phone's browser.
Everything of it is in Termux: `proot-distro remove localix` and those two files take it away.

Termux comes from F-Droid or its GitHub releases. The one in Google Play starts programs in another
way, which the daemon's executable does not fit outside a distribution, and is not tried.

## Running it

```sh
localixd acp [--embedded]    # ACP on stdin and stdout: through the folder's serve, started when none runs
localixd serve               # the daemon, in the foreground, on ~/.localixd/daemon.sock
localixd serve --detach      # the same in the background: returns once it answers on its socket
localixd stop                # stops the folder's serve, if one runs
```

A folder has one `serve`, shared by every client. `acp` carries its stdio to it byte for byte, so
every editor window and script shares the same sessions and harness processes, and a window
closed mid-turn leaves the turn running there for whoever watches. When none answers, `acp`
starts one in the background: detached from the editor (a process group of its own, no input),
its log in `daemon.log` in the folder (0600, moved aside past 5 MB) unless `LOCALIXD_LOG_FILE`
names another. Once that `serve` holds the socket and listens it says so on a pipe, and `acp`
bridges to it; `acp` waits for that at most 20 seconds. When the folder's socket path is too long
for a socket, the start fails, or that time passes, `acp` serves on its own, as `--embedded` does,
and says why in its log (`serve.not_started`). `--embedded` always serves on its own, never
through `serve`.

On a Mac, a browser's files are marked as downloaded, and so is every file made by a program the
browser started, the browser extension's `localixd acp` among them. macOS would then stop the
programs your agents build. So where its own files are marked, `acp` (and `serve --detach`) has
macOS start `serve` in its place, by a job of launchd that lives for the start alone: nothing is
added to your login items, and the environment is handed over on a private socket, never written
down. macOS then counts localixd as a program of its own, so it may ask you once more whether
localixd may read your Documents or another protected folder. When launchd refuses, `serve` is
started as anywhere else and the log says why (`serve.marked`).

The prompts that wait in the chats' queues are `serve`'s: a daemon on its own neither
shows nor sends them, and what waits in its own queues goes with it.

Two `acp` started at once with no `serve` running start at most one: the socket is claimed under
the lock of `daemon.pid`, the `serve` that loses says the other is running and exits 0, and both
`acp` bridge to the winner. A `serve` started by hand while one runs prints
`localixd: already running on <socket> (pid <n>)` and exits 0; a socket left by one that died is
replaced.

A `serve` older than the `acp` that reached it is replaced when it is idle. A `serve` started
from another file (an older install, an app's own copy, npm) does not follow the file a newer
`acp` runs from, so it can hold the folder after an update. `acp` judges the `serve` by its
answer to the client's `initialize`, held until then: older is a version under
`ai.localix/daemon` below the `acp`'s own, no such key at all, or a protocol below the one the
`acp` would speak to that client.

Ending a `serve` ends what runs in it: its turns fail and its terminals' programs end. So `acp`
first asks the older `serve`, on a connection of its own and within 5 seconds, for
`_ai.localix/terminals/list` and every page of `session/list` (at most 64). It is idle when no
session's `ai.localix/turn` is `running`, `waiting` or `unknown` (a turn seen only outside the
daemon does not count: it does not run there) and no terminal's program still runs. A `serve`
before protocol 5 does not say turns, and one that does not answer in time cannot say either.

Only an idle `serve` is replaced: `acp` ends it as `localixd stop` does, starts its own and sends
it the same `initialize`, so the client reads one answer, the new daemon's. Nothing else the
client sent is read before that answer, so no line is lost or sent twice. Only the pid that
`daemon.pid` named before the old `serve` answered is signalled, and only while that process
still holds the socket: a `serve` another `acp` started in the meantime is left alone, and so is
one whose claim wrote no pid.

A `serve` that holds work, or cannot say, is kept, and so is an idle one that could not be ended.
The client reads its answer with `ai.localix/outdated` on the result's `_meta`: `serveVersion`
(absent when it said none), `acpVersion`, and `idle` (`yes`, `no` or `unknown`). A client shows
that an older daemon still holds the folder and lets the person restart it when they choose:
`localixd stop`, then the client starts `acp` again. A newer `serve` is left alone. An `acp`
replaces at most one `serve`, and its log says what it did and why (`serve.older`, `serve.kept`,
`serve.replaced`).

`serve --detach` starts the folder's `serve` as `acp` does (detached, its log in `daemon.log`)
and waits for the line it says once it listens: it prints that line and exits 0, or prints that a
`serve` already holds the folder and exits 0, or says why none started with the last lines of its
log and exits 1. Its other flags are the `serve`'s.

A `serve` started by `acp` or `serve --detach` reads the login shell's `PATH` as it starts
(`$SHELL -lc`, at most 3 seconds) and adds its folders after its own: the harnesses it starts, and the shell of a
terminal, find their commands on that `PATH`, and an editor started from the Dock has a short one.
So does any daemon whose `PATH` holds only the system's folders (`/usr/bin`, `/bin`, `/usr/sbin`,
`/sbin`), as one started by the system or by an app opened from the Dock has; one with no `SHELL`
names the shell a new account gets (`/bin/zsh` on macOS, `/bin/sh` elsewhere). A `serve` started
by hand uses the `PATH` of the shell it was started from. A client's refresh of the harnesses
(`_ai.localix/harnesses/refresh`) reads the login shell's `PATH` again first, with the same
deadline, so an agent installed since the start into a folder `PATH` did not list is found, and
that folder is followed from then on. It keeps running once started; to keep one under your own
supervisor, run `localixd serve` in tmux (`tmux attach -t localixd` shows its log), screen or a
service manager before any `acp` starts one.

A harness's process starts when a session needs it, and as soon as a client asks
`session/options` for a new chat in it (the composer of a new chat), so the `session/new` that
follows finds it running instead of waiting out its start; the options are answered at once either
way, and a start that fails is logged and fails as any start does. A process nothing holds (no
session a client watches, no turn, no work beside one, no question waiting, no request in flight,
and its start done) is stopped as a group after ten minutes, the time counted from when the last of
these ended or from the last such `session/options`. `daemon.toml` sets that time:

```toml daemon
[harnesses]
idle_minutes = 30 # 1 to 10080 (a week); absent, 10
adapters = false # absent, the adapter of an agent on PATH is installed (harnesses.md)
learn = false # absent, each agent is asked what it offers before any session (harnesses.md)
```

At most 16 terminals run at once (one whose program ended holds no place), and each keeps 10,000 rows of history above its screen,
or 16 MiB of it when that comes first ([terminals](terminals.md)). `daemon.toml` sets them, for
the terminals opened after the daemon's next start:

```toml daemon
[terminals]
open = 32 # 1 to 256; absent, 16
history_lines = 50000 # 100 to 1000000; absent, 10000
history_mib = 64 # 1 to 1024; absent, 16
```

`serve` refuses a `daemon.toml` it cannot read. `acp --embedded`, and `acp` serving on its own,
run exactly when `serve` cannot, so for such a file they log a warning (`daemon_toml.ignored`,
naming the file and the error) and use the defaults.

A session whose harness was stopped opens again in a new process on its next use (D6), as after
the harness ended on its own.

`serve` follows the file it was started from. When that file is replaced (`install.sh` links
`~/.local/bin/localixd` to a new version, or a plain file there with a link, npm writes a new
file) it retires: it serves on until no
session has a turn running, work beside one or a question waiting (D6), no queue goes on and no
terminal's program runs, a shell at its prompt included, then ends as on SIGTERM. One that is to be there with no client
of this machine to start it, as `serve --detach` started it or remote access is on, then runs the new
file in its own process, with the same arguments (not on Windows; on a Mac, one whose files are
marked as a browser's is started anew by macOS instead); any other is started by the next
`acp`. A restart a client asks for (`_ai.localix/daemon/restart`) does not wait for terminals.
`localixd stop` ends it at once, as SIGTERM does: its harnesses are stopped, so a turn in flight
fails. Either way the daemon ends only once the store has written what it told its clients,
however soon after an answer a client closes, and it closes every client connection; once the
daemon has ended, it waits at most 5 seconds for a client that stopped reading.

How `acp` exits is a contract for the client that started it:

| `acp` exits | Means                                                                                                                                                                                  | The client                                                                   |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 0           | its input closed and every request but a turn was answered, or the `serve` it bridged to ended on purpose (retired after an update, `localixd stop`) and closed the connection cleanly | may start `acp` again at once, quietly: it starts or reaches the new `serve` |
| 1           | the bridge failed, or the `serve` ended without closing the connection (killed, crashed)                                                                                               | treats it as a crash (back off before starting again)                        |

A client ends `acp` by closing its input, as ACP's stdio transport has it: every request read
before the end is still answered, so `printf '<initialize line>\n' | localixd acp --embedded`
prints the answer, and then `acp` exits. A turn in flight is not waited for. Through `serve` it
goes on there for whoever watches; `--embedded` stops its harnesses as it ends (each within the
stop's grace), so the turn fails as its harness ends, and a v1 client is answered that failure for
its `session/prompt`.

An editor that runs ACP agents takes it as one entry: the command `localixd`, the arguments
`["acp"]`. In Zed's settings, for example, that is
`{ "agent_servers": { "Localix": { "command": "localixd", "args": ["acp"] } } }`.

Besides stdio, `serve` listens on its Unix socket and, when its flags or `daemon.toml` open one,
on a TCP port. Both carry ACP over WebSocket; [protocol.md](protocol.md#connecting) has the framing,
and [devices.md](devices.md) says which device each connection is.

### Where serve listens

Where `serve` listens is decided when it starts, flag first, `daemon.toml` second, the default
last, so a port can be opened for one run without editing the file:

| Flag                   | Over in `[listen]`              | Default | What                                                                                                                                                  |
| ---------------------- | ------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--listen <host:port>` | `tcp`                           | none    | the TCP port; the host is an IP address (`127.0.0.1`, `0.0.0.0` or `[::]` for every interface, a LAN address) or `localhost`, never a name to resolve |
| `--allow <list>`       | `allow`                         | none    | who else may connect to the port: addresses and blocks, comma separated (`10.0.0.5,192.168.1.0/24,fd00::/8`); this machine always may                 |
| `--origin <list>`      | `allowed_origins` (added to it) | none    | pages, beyond the port's own, that may connect                                                                                                        |
| `--insecure`           | `insecure = true`               | off     | lets a port other machines reach carry tokens in plain `ws://`                                                                                        |
| none                   | `local = false`                 | on      | with no `tcp`, listens on `127.0.0.1:7787` for pages' own streams alone                                                                               |

A connection from an address the allow list does not name is closed before anything it sent is
read; the log says its address (`tcp.refused`) and `access.log` a refusal, `address not
allowed`. The start's log line `tcp.listening` says the host and port, who may connect, and where
each value came from (`flag`, `daemon.toml`, `default`).

With no TCP port set and the relay on, `serve` still listens on `127.0.0.1:7787`, for one path
alone: `/v1/local`, where a page of your account reaches this machine with no relay between, by
the same end-to-end handshake as through the relay and no token
([link.md](link.md#the-same-stream-on-this-machine)). Every other path there is `404`. When
another program holds the port, the log says `local.unbound` once and pages go through the
relay; `local = false` turns it off.

A loopback port (`127.0.0.1`, `[::1]`, `localhost`) needs nothing more. A port other machines
reach is refused at start unless both an allow list and `--insecure` (or `insecure = true`) are
given, as some databases refuse a network port with no authentication: the refusal says which of
the two to add. Today a device's token crosses such a port in the clear, so whoever can watch
that network can read it and connect as that device; `--insecure` says you accept that, on a
network you trust. A login by the daemon's password that also encrypts the connection is coming
and will take its place; until then, a tunnel that ends on `127.0.0.1` keeps the token off the
network.

```sh
localixd serve --listen 0.0.0.0:7787 --allow 192.168.1.0/24 --insecure
```

is the same as running `localixd serve` with

```toml daemon
[listen]
tcp = "0.0.0.0:7787"
allow = ["192.168.1.0/24"]
insecure = true
```

## The daemon's folder

Everything lives in the daemon's folder, `LOCALIXD_HOME`, else `~/.localixd` (0700, narrowed when
wider, refused when another user's). No files or git call, and no session, may use that folder,
by whatever name it is reached: a folder is checked by its real path, links followed, and on macOS
without the data volume's mount point (`/System/Volumes/Data`); one with no real path is missing.
A files call in a folder above it reads and changes nothing in it (`outside`), and moves, copies or
deletes no folder that holds it. When that name, or a folder on its way, is a link, the link is
kept the same for files and git calls: neither moves, deletes or replaces it.

On Windows, built from source (there is no release for it yet), the folder is
`%LOCALAPPDATA%\localixd` unless `LOCALIXD_HOME` says; where this page says 0600 or 0700, its
files and folders are its owner's alone by an access list that names only them, and `daemon.sock`
is a small file naming the named pipe the one `serve` listens on, which only its owner may open and
no other machine may reach. A folder is named as Windows writes it, `C:\…` (any drive letter, given
upper-case back) or a share's `\\server\share\…`; a client may write `/` for `\`, a lower-case
drive or another case of a name, and the daemon answers with the folder's real path, compared
without regard to case. A device limited to folders is refused a share none of them is on before
the daemon asks its server anything. The verbatim forms (`\\?\C:\…`, `\\.\…`) are refused as not absolute.

| File                         | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `daemon.toml`                | `[listen]` (socket, TCP port, allow list, allowed origins, insecure), `[relay]` (the relay and whether it is on, [link](link.md#commands)), `[harnesses]` (how long an unused harness process runs) and `[account]` (the issuer, [account](account.md#the-issuer))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `harnesses.toml`             | the person's harnesses and changes to the ones they added                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `access.toml`                | each device's profile, allow, ask and deny lists, folders and harnesses                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `devices.json`               | which device each token and browser key is (0600, written by the daemon)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `access.lock`                | empty; locked while `access.toml` and `devices.json` are changed, so one change of the daemon or of `localixd devices` waits for another (0600)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `harnesses.installed.json`   | what `harness add` installed (written by the daemon)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `registry.cache.json`        | the ACP registry as last fetched                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `token`                      | the owner's token for the TCP port (0600, made when missing)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `account.json`               | the Localix Account this machine is signed in to and its refresh token ([account](account.md#what-is-kept); 0600, written by the daemon)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `device.key`, `identity.key` | the machine's Ed25519 key it proves itself to the relay with, and its X25519 Noise key ([link](link.md#keys); 0600, made by the first `serve`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `trust/log.json`             | the account's trust log as this machine holds it: every entry, where it stands, a conflict or split to settle ([trust](trust.md#on-each-machine); 0600 in a 0700 folder, written by the daemon)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `link.status.json`           | how the link to the relay fares, read by `link --status` (0600)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `daemon.db`                  | the session id map (whether each harness keeps its session yet, and where each came from: made here or found in its harness's list; for each made here what the list shows: its own title, when it was made, when the person last wrote and when its last message came), titles, the models the person starred, the settings the person's clients keep, the projects the person opened, the person's work (tasks with their place on the board, notes, steps and links, their projects' ids and limits, a day's receipts of changes), the prompts that wait in their chats' queues, until each is sent or taken out, with the keys of those that left for a day, the system sessions applications made until their harnesses have deleted them, the applications' own dialogs (`aside`) until they are deleted, the key of the product that made each session where it said one, what the person chose among each session's options, the program each is at work in and the pictures of such programs (128 at most), each harness's last options and slash commands (SQLite, 0600; format 18: an older file is migrated in place, below) |
| `daemon.sock`                | the Unix socket of the one `serve` (0600)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `voice/`                     | what speaking needs, once a client added a pack of languages: the packs, the files they all need, and what is there, with the size and the digest each file is held to as it is read, and which languages were chosen (`kept.json`); never a sound or a word (each file 0600, whole or not there)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `daemon.pid`                 | the pid of the `serve` that claimed the socket, locked while a claim is made (0600)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `daemon.log`                 | the log of a `serve` that `acp` started, unless `LOCALIXD_LOG_FILE` names another (0600)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `access.log`                 | connections, refusals, pairings and revokes, ids and reasons only (0600)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `daemon.db.bak-v<N>-<time>`  | the store as it was before a migration from format `N` (SQLite, 0600; never deleted by the daemon)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

The daemon stores which of its ids stands for which harness session and what it last learned of
each harness, nothing of a conversation: sessions stay where the agents keep them (D5 in
`AGENTS.md`). A prompt that waits its turn is no agent's yet, so the daemon keeps it until it goes.

### The store's format

`daemon.db` carries its format's number (`pragma user_version`); this daemon writes 18. A file of
an older format a released localixd wrote (5, written by 0.1.0 to 0.6.1) is migrated in place the
first time a newer daemon opens it, one step per format, each step all or nothing. Before the
first step, a file that holds anything is copied whole beside itself, as
`daemon.db.bak-v<from>-<unix time>` (0600), and the log says so at `warn`: the event
`store.migrated` with `from`, `to` and `backup`, the copy's path.

If the copy cannot be made (a full disk, a folder that takes no new file), the file is not
migrated and the daemon does not start; the error names the copy it tried. To go back to an older
localixd after a migration, stop the daemon and put the copy in the file's place
(`mv daemon.db.bak-v5-<time> daemon.db`, removing `daemon.db-wal` and `daemon.db-shm`); what
changed since the migration is lost with it. The daemon never deletes a copy: remove them when
you no longer need to go back.

A file of a newer format, written by a newer localixd, is refused and left exactly as it was: the
error names its format and this daemon's, and says to update localixd. A file of a format no
release wrote (1 to 4) is refused the same way; move it away to start again.

### The log

The log is one JSON line per event on stderr, or in the file `LOCALIXD_LOG_FILE` names;
`LOCALIXD_LOG` is `debug`, `info`, `warn` (the default) or `off`. It holds ids, names and numbers,
never a prompt or a reply, nor a word or a sound of a voice; a field named like a secret is written `[redacted]`. The log file and
`access.log` are moved to `<file>.1` past 5 MB, one kept. A session list read that a stopping
daemon cut short is logged at debug, not warn (`sessions.read`): nothing failed.

## Commands

```sh
localixd serve [--listen <host:port>] [--allow <list>] [--origin <list>] [--insecure]
localixd acp [--embedded] [--machine <device>]
localixd stop                        # the folder's serve, if one runs; 0 when none does
localixd harnesses [--json]          # the harnesses it knows and whether each can run here
localixd harness check <id>          # start one, make a session, close it; how it went
localixd harness available           # the agents the ACP registry lists
localixd harness add <id> [--force]  # an agent of the registry, checked against its digest
localixd harness remove <id>         # an added harness, with its download; a client's entry of harnesses.toml
localixd link --status              # the link to the relay, up while signed in with remote access on
localixd remote on | off | status    # remote access: whether the account's devices reach this machine
localixd identity                    # this machine's key fingerprint and device id
localixd machines [--json]           # the account's other machines online
localixd devices                     # the account's trust log: its devices, requests, fingerprint
localixd devices list | show | add | set | allow | ask | deny | revoke | log
localixd devices trust | requests | approve | remove | rename | enroll-key | join | trust-reset
localixd login [--code] [--enroll-key <key>]   # sign in to a Localix Account (by the log: then join its devices)
localixd logout
localixd account                     # which account this machine is signed in to
localixd licenses                    # the licences of the third-party code in this executable
localixd help [command]
localixd -v, --version
```

Every command and group has its help (`localixd harness --help`, `localixd help devices`). A
usage error is said on stderr with exit 2; a command that fails says why with exit 1. The
harness commands are in [harnesses.md](harnesses.md#adding-one-from-the-registry), the link and
machines commands in [link.md](link.md#commands), the device commands in
[devices.md](devices.md#commands), the account's in [account.md](account.md#commands), and the
trust log's in [trust.md](trust.md#commands).
