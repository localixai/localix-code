# localixd-core

The sans-IO core of `localixd` (AGENTS.md P1, P2): one state machine that is told what
happened and when, and says what to do. No I/O, no clock, no runtime: the shell
(`crates/localixd/src/shell.rs`) owns it, feeds it inputs from one bounded mailbox, sleeps until
`Core::next_due` and nothing else (E5), and hands each effect to the adapters
(`crates/localixd/src/adapters.rs`).

## The interface

```rust
let effects = core.on(now, input); // drains in order; Effect::Exit once the daemon may end
let due = core.next_due();         // the one moment the shell arms, re-read after every step
```

- `Input` (`src/input.rs`) is every event: `Client(ConnId, ClientEvent)` (opened with its grant,
  a request, a notification, an answer to our ask, closed), `Harness(HarnessConn, HarnessEvent)`
  (the same, and `Ended` when its process exits), `Store(AskId, StoreAnswer)`,
  `Read(AskId, ReadAnswer)`, `Git(AskId, GitAnswer)`, `Watch(WatchEvent)`, `Grants` (every
  device's grant after `access.toml` changed: each open connection is regranted, one whose device
  is no longer let in is closed), `Due`, `Shutdown`. Frames are parsed at the edge
  (`Input::from_client`, `Input::from_harness`): a machine is handed a typed call, or the core
  answers `-32601` or `-32602` itself.
- `Effect` (`src/effect.rs`) is every command: `Client(ConnId, ToClient)` (answer, notify, ask,
  withdraw), `CloseClient`, `Spawn`, `Harness(HarnessConn, ToHarness)`, `Stop`,
  `Store(AskId, StoreCall)`, `Read`, `Git`, `Watch`, `Log`, `Exit`. There is no timer effect:
  due moments are `World::arm` and `next_due`.
- Requests in flight are numbered by the core (`AskId`) and kept with what waits for them and
  where they went, so the end of a peer fails each one (`World::asks_to`).
- `Effect::Exit` comes once the daemon is shutting down, no harness runs and the store has
  answered every call (`World::ended`), so what a client was told is on disk first
  (`tests/sessions/exit.rs`).
- `Boot` (`src/lib.rs`) is what the shell read at start: the harnesses, the run's seed and wall
  clock, access's `Settings` (the daemon's own folder, the ask timeout; `AccessFile::settings`),
  each harness's facts saved by earlier runs (`Store::facts`), so the picker offers a
  harness's options before it answers this run, and each harness's `limits` as the core's own
  `usage::Limits` (made from its definition by `crates/localixd/src/limits.rs`).
- The ACP version (D3) is the shell's, before the core: a connection's frames pass its wire
  (`crates/localixd/src/versions.rs`) before `Input::from_client`/`from_harness` and after each
  `Effect::Client`/`Harness`, so a v1 client or harness reaches the core as v2 and a harness that
  answers another version reaches it as `LOWER_VERSION`.
- The `_meta` boundary (D4) is cut in one place each way: every frame to a harness goes through
  `World::send_harness`, every frame from one through `Input::from_harness`, both with
  `boundary` (`tests/boundary.rs`). No family cuts `_meta` itself. Before the cut,
  `boundary::said` reads the `_meta` of a `session/update`'s update or of an answer's result as
  it came, carried beside the cut frame (`HarnessEvent::Notified`/`Answered`'s `said`) for usage
  alone, which takes a window's numbers out of it and passes none of it on.

## Families

Each concern is a **machine** (`src/machine.rs`, `trait Machine`) with its own state, routed by
`src/core.rs`. A machine names its own types for the slots the core routes, and acts only through
the `World` it is lent for one step (`src/world.rs`): answer, notify, ask a client, ask a harness
(`ask_harness`, which starts it on first use), call the store, arm and disarm a due moment, emit
an event, log. A machine never builds a frame, numbers a request, or reads another machine.

| Slot (associated type) | What it is                                                  | Registry it joins    |
| ---------------------- | ----------------------------------------------------------- | -------------------- |
| `Call`                 | a client's request the family serves (`impl route::Family`) | `route::Call`        |
| `Note`                 | a client's notification it takes                            | `route::Note`        |
| `HarnessCall`          | a harness's request it serves                               | `route::HarnessCall` |
| `HarnessNote`          | a harness's notification (`session/update`)                 | `route::HarnessNote` |
| `Waiting`              | what one of its asks waits for, handed back in `answered`   | `machine::Waiting`   |
| `Due`                  | one of its due moments, handed back in `due`                | `machine::Due`       |
| `Event`                | what it tells the other machines, after the step            | `machine::Event`     |

A slot the family does not fill yet is `machine::Unfilled`, a type no value of which is ever
made: it parses nothing and its arms are unreachable without a `match` on nothing. Filling a slot
is replacing the alias with an enum in the family's own file and its `Family::parse`; the
registries already carry the variant. Every event reaches every machine's `event` after the step
that raised it; `closed` is called on every machine when a client leaves.

A client's request goes `initialize` first (else `-32600`), then the access gate
(`Access::gate`: pass, refuse, or hold until `access::Event::Released`), then its family. The
gate reads what a call touches from the family: each family's `Call` implements
`access::touches::Touches` beside its own definition (`sessions/call.rs`, `index.rs`,
`protocol.rs`), matched without a wildcard, so a new variant does not compile until it says what
it touches. A call that names a folder is held while the gate reads the folder's real path
(`ReadCall::Folder`), and decided by it: a link inside a granted folder is decided by where it
points, and so is one into the daemon's own folder. A call the device may make in no folder is
refused before that read, and so is one on a Windows share none of the device's folders is on
(`access/unread.rs`): the read would be asked of another machine. The call runs in the folder it
was allowed in: `Released` carries the real path, `Touches::decided` puts it in place of the one the
client wrote, and a files, git, terminals or sessions call whose folder leads elsewhere by the time
it starts is `-32602`, "the folder changed". `tests/route.rs` holds every family to the
route's rules: no method claimed twice, every claimed method has its row in the access tables.

## Where a helper's work goes

Each helper owns its files and nothing else. Shared files are not edited, with one exception:
a `StoreCall` and `StoreAnswer` variant may be **appended** (with its arm in
`crates/localixd/src/store.rs` and in `crates/testkit/src/fake.rs`).

### b: sessions

Owns `src/sessions.rs`, which becomes `src/sessions/` (`mod.rs` the machine; one file each for
routing to a harness, streams, the book, tail, places, chunk merge, prompt keys, held sessions).
Fills `Call` (prompt, cancel, load, resume, close, options), `Note`, `HarnessCall` (permission,
form, file), `HarnessNote` (`session/update`), `Waiting`, `Due` (quiet periods, idle stops) and
`Event`. Asks the harness through `World::ask_harness` and `notify_harness`, never `Effect`
directly. The conformance case `session_new_through_harness` is b's and c's to make pass: the
model picker and option list in the answer are b's. A session its harness does not keep yet (no
turn: `Live::kept`, the store's `SessionRecord::kept`, marked by `StoreCall::Keep` at its first
prompt taken or a turn the harness says it runs) that the harness no longer finds is made anew there (`sessions/remade.rs`), and its
picker offers every harness however often it is opened; each client is shown the picker its device
may use (`picker::shown_to`, `note_for`). Tests: `tests/moves/restart.rs`, `remade_props.rs`,
`values.rs`; the conformance case `session_reopened_by_a_new_daemon` runs it over five daemons.

The MCP bridge is a module of its own below b, which owns it and says where a chat is (`bridge.rs` its state, `bridge/rpc.rs` the JSON-RPC it reads
and answers, `bridge/calls.rs` the calls): a client's `acp` MCP servers are given to the harness
as the bridge's `http` server where the session's params are made, `Input::Mcp` is a message the
harness posted there, relayed to the client that last declared the server as `mcp/message`
(`Waiting::Bridge`, its deadline `Due::Bridge`), and `Effect::Mcp` the reply the shell's listener
(`crates/localixd/src/mcp.rs`) writes back. Tests: `tests/mcp.rs`, the model in
`bridge/tests.rs`, and `crates/localixd/tests/mcp.rs` through a real harness.

### The queues

`src/queue.rs` (`queue/`) serves `_ai.localix/queue/*`: a line a session (`queue/line.rs`), each a state
machine that holds what the store kept and does one write at a time (`queue/step.rs`,
`queue/decide.rs`), so a call is decided on the queue as it is. The queues name no session's state:
the core settles them once a step is over (`Core::settle_queues`), telling each line whether a turn
of its session runs, and what is to go, to stop or to be told is a `queue::Event` the sessions hear
(`sessions/queued.rs`), which answer with `sessions::Event::{Ended, Stopped, Prompted}`. A prompt is
marked in the store before it is handed over, so one that was on its way as the daemon stopped is
told as `unsure` and goes again only by a person's word. Tests: `tests/queue.rs` and `tests/queue/`
(the races one by one, a restart, the devices' rights, and `props.rs`, random runs against what a
person may count on).

### c: the index

Owns `src/index.rs` and `src/index/`. Serves `session/list`, `_ai.localix/sessions/since` and
`_ai.localix/session/rename` as `Call`; hears the sessions' own events (`sessions::Event`) through
`event`; sends `_ai.localix/sessions/changed` to every peer that may list the session
(`World::tell`). It holds only the sessions the daemon made, seeded from the store
(`Boot::listed`); no harness's own list is read (LXD-051). The cursor's epoch is `World::random`.

What is there: `src/index.rs` the machine; `index/rows.rs` the rows in list order, `listing.rs` the
order, pages of 200 and the opaque cursor, `changes.rs` the numbered changes (the log itself is
`src/numbered.rs`, 1,000 kept, which the work's `work/log.rs` is made of too), `own.rs` the
sessions' own events (`Created` answered by `Event::Listed`, `Turned`, `Titled`, `Deleted`),
`rename.rs` a person's title, `serve.rs` the two reads, `tell.rs` who hears. Tests:
`index/tests.rs` (pages, cursors, `Listed`, the store's list) and `index/tests/` (the first turn,
the order, what `since` gives).

### d: access

Owns `src/access.rs` (then `src/access/`). Fills the gate's `Ask` decision (a desk asked through
`World::ask_client`, the request held with `Gate::Hold` and released by `Event::Released`), the
guard, the `_meta` boundary (what a client may set and what it is shown), the daemon's own folder
(no session in it), limits, and `_ai.localix/access/*`, `_ai.localix/devices/*` as `Call`.
Changes a connection's grant with `World::regrant`.

`_ai.localix/devices/invite | list | revoke` (`src/access/devices.rs`, `src/io/devices.rs`) are
asked of the shell as `Effect::Devices` and answered by `Input::Devices`; a revoke's new grants
arrive as `Input::Grants` before its answer, so the revoked device's connections are closed
first. Tests: `tests/devices.rs`.

### Files, git, the machine, the pool

`src/files.rs` (`files/call.rs`, `said.rs`, `watches.rs`) serves `_ai.localix/files/*`, `src/git.rs`
`_ai.localix/git/*`, `src/host.rs` `_ai.localix/machine/info` and `_ai.localix/harnesses/list`.
Each call's root is read first as the machine has it (`ReadCall::Folder`, S2), then made by the
shell: `ReadCall::Files` (a `FilesOp`, the shell's `crates/localixd/src/files.rs`),
`Effect::Git` (a `GitOp`, driven over `localixd-git`'s operations by
`crates/localixd/src/git.rs`), `ReadCall::Machine` (`crates/localixd/src/machine.rs`); a refusal is
said in ACP's codes with the SDK's wording (`files/said.rs`). One change that puts something in a
folder at a time (`files/turns.rs`), in the order they came: each takes its place before its folder
is read, and gives it back when it is refused or the owner is asked about it. A root's watch is
one `WatchCall::FollowFiles` however many connections follow it; its `WatchEvent::Files` is told
to each follower still allowed `files.read` there.

`_ai.localix/harnesses/refresh` (`src/host.rs`) asks the shell for every harness checked again
(`ReadCall::Harnesses`, `crates/localixd/src/catalog.rs`: the registry fetched, then the sources
and versions as at boot) and takes what it found (`harnesses/refresh.rs`): a
harness gone is `missing`, one found speaking neither ACP v1 nor v2 stays `unsupported` while it
is started the same way, and the version its `initialize` said, where its command printed none,
is kept while it is started the same way. One check runs at a time; the refreshes asked while it runs share the next one. What
changed is told to every client before the callers are answered. The machine is checked too when
the first client starts listening, and while one listens, when a folder of the shell's PATH
(`Input::Started`) or an install folder changes (`host/check.rs`, `host/installs.rs`). The shell's
check first makes the adapters of the agents on PATH ready (`crates/localixd/src/warm.rs`) and
reports each step (`Input::Preparing`); the host keeps that report and tells it to every client
as `_ai.localix/harnesses/preparing`, and within `harnesses/list` (`host/preparing.rs`).

The pool (`src/harnesses.rs`, `harnesses/start.rs`, `end.rs`, `idle.rs`, `states.rs`, `warm.rs`) starts a
harness on first use and refuses one by its state (missing, unsupported) or for ending
`CRASHES` times in `CRASH_WINDOW_MS` (until `CRASH_COOLDOWN_MS` after the last end), each in
the SDK's words. A process is let go at once when it answers `initialize` in another
version (its state becomes `unsupported`, `_ai.localix/harnesses/changed` is told) or fails it,
and when nothing has held it for its idle time (`Boot::harness_idle_ms`, `daemon.toml`'s
`[harnesses] idle_minutes`, else `IDLE_MS`): after every step the core asks the sessions whether
they hold each harness (`Sessions::holds`: a watcher, a turn, work beside one, an open
question) and the pool arms one due moment for a ready process held by nothing and no request in
flight, or disarms it (`World::settle_idle`). What was asked of a process let go or ended fails
after the step (`World::failing`); a new process of a harness waits until the one let go has
ended, so two never run at once. `session/options` for a new session warms its harness
(`harnesses/warm.rs`, `World::warm`): started after the answer when it has no process, its idle
stop armed anew from that moment when it has one.

`src/models.rs` serves `_ai.localix/models/favorites` and `favorite` and tells
`_ai.localix/models/favorites_changed`: the models the person starred, one list for the machine
(D5). The list is read from the store once, at boot (`Core::with_favorites`), and held; a change
is written whole (`StoreCall::SetFavorites`) and answered, and told to every client that speaks
the extension, only once the store has kept it. A call that changes nothing is answered and
neither written nor told; a star past `FAVORITES_MAX` (200) is `-32602`, never dropped.

`src/prefs.rs` serves `_ai.localix/prefs/get` and `set` and tells `_ai.localix/prefs/changed`: the
person's settings, one map of keys to JSON values for the machine (D5), whose values the daemon
never reads. The map is read from the store once, at boot (`Core::with_prefs`), and held; a change
is written one key at a time (`StoreCall::SetPref`, `None` removes it) and answered, and told to
every client that speaks the extension, only once the store has kept it. A call that changes
nothing is answered and neither written nor told; a key that is no `PrefKey` is `-32602` at
parse, and a value past `PREF_VALUE_MAX` (16 KiB of JSON) or a new key past `PREFS_MAX` (256) is
`-32602` here, nothing kept and no key dropped.

`src/projects.rs` serves `_ai.localix/projects/list`, `open`, `close`, `pin` and `forget` and tells
`_ai.localix/projects/changed`: the projects the person opened, one list for the machine (D5),
read from the store once, at boot (`Core::with_projects`). `open` asks the shell for the folder's
project root (`ReadCall::Project`: the nearest folder holding `.git`, else the folder, by its real
path, never walking up to the home), checks `files.read` there when the root is above the folder
asked (S1), and holds the root for the connection. Every change is a new list from
`src/projects/list.rs` (pure: the order, `PROJECTS_MAX` 100, `PINNED_MAX` 32), written whole
(`StoreCall::SetProjects`) and answered and told only once kept; a refusal puts the list back. A
root held, listed and not the home is warm: the projects raise `Event::Warmed`, and the files
family follows it with its one watch (`files/watches.rs`) and has the shell keep its search
listing (`Effect::Listing`: `ListingCall::Warm`, `Stale` at a change under it, `Cool`), until
`Event::Cooled` when no connection holds it or it leaves the list. Events only, no timer (E5).

`src/daemon.rs` serves the daemon's own family, for `devices.manage` alone (S1):
`_ai.localix/daemon/info` reads the shell's facts (`ReadCall::Daemon`) and adds the version,
protocol and start the core knows; `_ai.localix/daemon/logs` reads the log's tail
(`ReadCall::Log`) and cuts it by count and level (`daemon/lines.rs`); `logs/follow` keeps the
connections that follow and says `Effect::FollowLog` when the first comes and the last goes, and
the shell's lines (`Input::Logged`) are told to them as `_ai.localix/daemon/log`.
`_ai.localix/daemon/restart` is answered by what the shell gave (`Core::with_restart`): refused
with its reason, or answered and then leaving as a stop does, prompts refused with `-32600`, the
turns that run given `RESTART_GRACE_SECONDS` (one due moment, P1), and `Core::restarting` read
by the shell after it ends to run its program again. A stop during it wins.

`src/usage.rs` (`usage/limits.rs`, `board.rs`, `resets.rs`, `view.rs`) serves `_ai.localix/usage/*`
(list, refresh, watch, unwatch) and tells `_ai.localix/usage/changed`: the daemon's usage board.
Nothing is read: a harness says its plan's windows itself, in the `_meta` of its updates and
answers, where its definition's `limits` say (`Boot::limits`, plain data the core owns:
`usage::Limits`, paths inside that `_meta`). `Usage::said` takes the one window a `_meta`
speaks of (`Limits::read`: a window name the rules do not know, a use that is not a number or a
word that is not there reads nothing; a use past the window's whole is all of it; a reset that
is not a whole number of its unit is left unsaid), keeps it, and tells each watcher whose device
may read that harness once when its use or reset moved. `list` and `refresh` answer at once what
the board holds; a harness without `limits` is `unavailable`, `not-supported`. Nothing is asked
on a period (E5): the one due moment per harness is its windows' nearest reset (`Due::Reset`),
armed only while someone watches; past it the figure is `stale` and the watchers are told.

### Not to touch

`src/lib.rs`, `src/core.rs`, `src/route.rs`, `src/machine.rs`, `src/world.rs`, `src/input.rs`,
`src/effect.rs` (but the appends above), `src/harnesses.rs` and `src/harnesses/`,
`src/protocol.rs`. A change one of them needs is asked of the core's owner, so two helpers never
merge into one file.

## Evidence

- V1: `src/clock.rs` (deadlines against a map), `crates/testkit/tests/model.rs` (every request
  answered as a model of the protocol's rules says), `tests/route.rs`; `tests/boundary.rs` (no
  key but the trace keys crosses either way), `tests/facts.rs` (the picker from earlier runs'
  facts), `tests/access.rs` (links out of a grant, into the daemon's folder, grants changed).
- V2: `crates/testkit/tests/sim.rs` runs 300 seeds of clients, harnesses that answer late or
  crash, and a moving clock, each held to `Log::check`, each run twice to the same trace; a
  failing seed names its replay (`LOCALIXD_SIM_SEED=<seed> cargo test -p localixd-testkit --test
  sim`). `crates/localixd/tests/sim.rs` runs the real shell on tokio's paused clock the same way.
  A family adds its own invariants to `Log::check` and its own steps to `Op`.
- V7: `benches/core.rs`, its fixture the test kit's quiet run (`Run::quiet`), so it follows the
  core as it changes; `scripts/check` runs every bench once (`cargo test --benches`). Budgets
  50 µs a client call and 150 µs a `session/new`, argued in the file. Measured on an Apple M5 laptop (2026-11-28, criterion medians): `initialize`
  3.5 µs, a method nobody serves 61 ns, a whole `session/new` 0.94 µs.
  `benches/index.rs`: a `session/list` page of 10,000 sessions filtered by `cwd` 0.29 ms
  (budget 2 ms); a whole read of 10,000 with 1,000 changed and told 16.7 ms (budget 25 ms).
  `benches/machine.rs`: a `files/list` of 5,000 entries through the core 0.96 ms, a
  `git/status` of 1,000 files 0.24 ms (budgets 2 ms each).
  `benches/terminals.rs`, a terminal's screen from the program's output to its viewer's frame
  (2026-12-06, the same laptop): a 64 KiB read of a build's output 0.22 ms (budget 4 ms), the
  whole 200 x 60 screen on an attach 43 µs (budget 2 ms), one changed row's frame 4.7 µs
  (budget 0.5 ms).
- The terminals family: `src/terminals/tests.rs` with `tests/steps.rs` and `tests/rig.rs` (256
  seeded runs against a model of who views what: every viewer's screen, built from the frames
  it was sent, is the screen drawn whole anew, whatever bytes the program wrote; a program's end
  is the last its viewers hear; a device that may not reach a terminal hears nothing (S1); a
  connection leaving only stops viewing (D6); every call answered once).
- The pool and the files family: `src/harnesses/tests.rs` (one start
  however many ask, missing named, the cooldown, a start that ended counted once, another version
  marked and refused, nothing after the end, the idle stop at its moment and the start after it)
  and `tests/model.rs` (512 cases: never two processes of a harness, every request answered or
  failed once, nothing left once every process ended); `src/files/tests.rs` (writes of a file one
  at a time in order, the watches, the refusals). The V2 simulation adds crashes at half rate,
  idle stops and the files, git and machine calls (`crates/testkit/tests/sim.rs`).
- The starred models: `tests/models.rs` (order, the calls that change nothing, the bound, the
  store refusing, the restart, any device, and 256 seeded scripts of two clients against a plain
  list); `crates/localixd/tests/conformance/models.rs` runs it through the real daemon and its
  SQLite store, restart included.
- The settings: `tests/prefs.rs` (set, set again and removed, values kept as given, the calls
  that change nothing, both bounds, bad keys, the store refusing, the restart, any device, and 256
  seeded scripts of two clients against a plain map); `crates/localixd/tests/conformance/prefs.rs`
  runs it through the real daemon and its SQLite store, restart included.
- The projects: `tests/projects.rs` (a folder and a repository's subfolder opened, the order, pins
  and their bound, forgetting, the list's bound, folders refused, each device's view and the
  root above its folders refused, the store refusing, the restart) and `tests/projects/warm.rs`
  (holds per connection, close and leaving, forgetting, the home, stale and dropped watches, and
  256 seeded scripts of three clients against a plain model of the list and the warm roots);
  `crates/files/tests/files/listings.rs` and `crates/localixd/src/files/tests/search.rs` hold a
  warm root's listing past `FRESH_MS` until a change; `crates/localixd/tests/conformance/projects.rs`
  runs the family through the real daemon and its SQLite store, restart included.
- The daemon's own family: `tests/daemon.rs` (info, logs cut by count and level, following and
  its effects, any other device refused) and `tests/sessions/restart.rs` (refused, answered and
  gone with no turn, prompts refused while a turn runs, the grace over, a stop winning);
  `crates/localixd/tests/itself.rs` restarts the real binary in place, and
  `crates/localixd/tests/conformance/daemon.rs` records the family.
- The usage family: `tests/usage.rs`: `daemon.rs` (the usage as a client sees it, a word in an
  update's or an answer's `_meta`, the harness's key never crossing, each device its own
  harnesses), `board.rs` (a reset, one due moment while someone watches), `limits.rs` (4,096
  seeded rules and `_meta` shapes read as a model says, and any JSON read without a panic) and
  `props.rs` (512 seeded scripts of watches, lists, refreshes, words said and a moving clock by
  four devices: every call answered once, each device shown and told only its harnesses, the
  board as the model holds it, each watcher told once per change); `src/usage/tests.rs`.
  `crates/localixd/tests/usage.rs` runs it through the real daemon: a harness with `limits`
  says a window and a watching client hears it. Fuzzed: `fuzz/fuzz_targets/usage_limits.rs`.
