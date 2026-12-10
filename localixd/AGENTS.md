# AGENTS.md: localixd

The guide for any agent working in this repository. `localixd` is one ACP endpoint over a
person's coding-agent harnesses (any ACP agent they add; the daemon has none of its own), on their
own machine: access per device, a sessions index, files, git and usage, and an outbound
end-to-end encrypted link through the Localix relay while the machine is signed in to a Localix
Account. The core speaks ACP v2 with the `_ai.localix/*` contract; a v1 client or harness is spoken to through the translator `acp1` (D3)
(`crates/contracts/tests/fixtures/ai.localix.schema.json`); what it does is in `README.md` and
the docs (`docs/`, read on GitHub), what each crate owns in the table of `docs/development.md`, "How it is built".
`sdk/` is the npm package `@localix-ai/localixd-sdk`, the TypeScript client, so that no client
keeps its own copy of the contract. `src/generated/` is flowapi's output from the daemon's
two schemas (D3); `src/` around it is the hand-written client layer with no I/O (`connect`, the
handshake's check, `readMeta`, line framing; `tsconfig.core.json` checks it without platform
types, P1); `src/node/` holds Node's transports (`localixd acp` on stdio, the `serve` socket's
WebSocket); `scripts/gen.ts` generates; `tests/` reads the conformance traces through the
decoders. Its `README.md` says how to use and change it.

Each rule has an id here and the lab's id beside it (the Localix Lab Engineering Standard, `LS-`
ids, `standard/README.md` in the lab's workspace repository). Cite the id in a change it touches.
A change that does not fit a rule is redesigned, or the rule is changed first in its own change
that says why; never excepted in code. "Checked by" names what holds a rule; **review** means
nothing does yet and a reviewer holds it.

## Layers (R)

| Id  | Lab id               | Rule | Checked by |
| --- | -------------------- | ---- | ---------- |
| R1  | LS-ARCH-1, LS-ARCH-2 | `contracts` (layer 0) depends on no crate of ours. | `tests/layers.rs` |
| R2  | LS-ARCH-2, LS-CORE-1, LS-DEP-1 | The pure crates (layer 1: `core`, `link`, `account`, `e2e`, `login`, `trust`, `vt`, `files`, `git`, `registry`, `harness`, `config`, `acp1`) depend only on `contracts` (`config` and `registry` also on `harness`, whose `HarnessDefinition` each makes and checks; `login` on `e2e`, whose sealed frames the channel a login keys is; `trust` on `e2e`, whose device key signs the account's trust log and whose X25519 key pair the enrolment's short code is agreed with (2026-12-10: one implementation of each curve, so no `ed25519-dalek` or `curve25519-dalek` of its own; a separate crate because the log is the account's and not the stream's: `e2e` stays the channel, `account` the sign-in); `core` on `vt`, whose port keeps the screen of each terminal the daemon runs; `e2e` on nothing) and on the pure vendors list. The list (2026-11-28): `agent-client-protocol-schema`, `serde`, `serde_json`, `thiserror`, `toml`; for `e2e` the computation-only cryptography it needs: `snow` (Noise handshakes), `aes` and `aes-gcm` (our own transport frames: snow caps a message at 65535 bytes), `curve25519-dalek` (raw X25519 for the key file and fingerprints), `hkdf`, `pbkdf2`, `sha2` (the pairing code's keys), `miniz_oxide` (deflate-raw before sealing, pure Rust; zlib-ng loses: a C build for a 2x gain on 1 MiB frames only), `zeroize` (secrets wiped on drop), `ed25519-dalek` (2026-12-10: the device key's signature the relay admits every connection by, on the same `curve25519-dalek` and `sha2`; signing only, no random source; ring loses, C in a pure crate, and ed25519-compact, a second implementation of the curve); for `vt`, a terminal's screen (2026-12-06): `ghostty-vt-sys` (libghostty-vt's raw bindings, the library linked statically: a terminal emulator, computation only, P5) and `memchr` (the marks of a frame a program holds back, looked for in every read of its output); for `login`, a password login (2026-12-05): `opaque-ke` (OPAQUE, RFC 9807, the asymmetric PAKE: the daemon keeps nothing equal to the password; sans-IO, the caller gives the random source), `voprf` (the hash its ristretto255 suite fixes), `argon2` (the password's stretch); for `config`, `toml_edit` (edits of the person's TOML files that keep their comments and layout, on the same spec-1.1 parser `toml` reads with; line edits lose every comment of a layout they cannot place: an inline table, dotted keys); for `trust`, the account's device trust log (2026-12-10): `sha2` (entries' hashes, the commitment and the transcript), `hkdf` (the six-digit code, HKDF-SHA256), `zeroize` with `alloc` (an enrolment key's text wiped on drop), `serde_json` (the enrolment's frames); a code made from the public keys alone loses, a relay that sees both keys first breaks it at the birthday bound (`crates/trust/tests/sas.rs`); for `account`, the Localix Account sign-in (2026-12-10): `sha2` (PKCE's `S256` challenge, the seed's expansion) and `rsa` (the ID token's RS256 signature verified against the issuer's published key, verification only: no key format, no random source; jsonwebtoken loses, ring or aws-lc-rs underneath, C in a pure crate). None does I/O or holds a runtime. | `tests/layers.rs` |
| R3  | LS-ARCH-2, LS-CORE-4 | An adapter (layer 2: `acp`, `transport`, `store`, `fs`, `process`, `http`) depends only on `contracts`, the system's ports (`os`, R6) and its own vendor: never on the core, a pure crate or another adapter. `os` depends on no crate of ours. | `tests/layers.rs` |
| R4  | LS-ARCH-2 | `localixd` (layer 3) is the one composition root: the command line, the shell, the assembly. Nothing depends on it. | `tests/layers.rs` |
| R5  | LS-ARCH-2 | `testkit` and `conformance` are dev-dependencies only; working code never names them. | `tests/layers.rs` |
| R6  | LS-ARCH-2, LS-CORE-4 | The system is a strategy at the bottom. What an adapter needs of the operating system is a port (a trait) with one implementation per system, chosen once where the port is composed (`Native`): `crates/os` for the ports every adapter shares (`PrivateFiles`, `Places`, `Shell`), and an adapter's own `os` module for its own (`process`: `ProcessTree`, `Processes`, `Pty`; `transport`: `Endpoint`; `fs`: its watch). There, and only there, working code names a system: `cfg(unix)`, `cfg(windows)`, `target_os`, `std::os::*`, `rustix`, `libc`, a Unix socket, `/bin/sh`, `HOME`, `SHELL`; and only `os` and `process` take a system's crate (`rustix`, `libc`, `windows-sys`), for any target; on Windows the adapters' own `os` modules are made of `os`'s safe Windows pieces (`localixd_os::windows`), so `windows-sys` is `os`'s alone (P5). Every port has a contract suite that names no system, run unchanged against each implementation (`crates/os/tests/contract/`, `crates/localixd/tests/process_ports.rs`, the socket cases of `crates/transport/tests/`). A new system is a new implementation of each port and nothing above them; a layer above that branches on one is redesigned. | `tests/layers.rs` (`layers/os_edge.rs`) |

`tests/layers.rs` is `crates/localixd/tests/layers.rs`; its tables (`LAYERS`, `PURE_VENDORS`, and
R6's `OS_PLACES`, `OS_CRATES` in `layers/os_edge.rs`) are where a new crate, a new pure vendor or
a new place the system may be named is decided. A dependency is never renamed past it.

## Design (P)

| Id  | Lab id | Rule | Checked by |
| --- | ------ | ---- | ---------- |
| P1  | LS-CORE-1, LS-CORE-2, LS-CORE-3 | Layers 0 and 1 are sans-IO: no runtime, file, socket, process, thread, environment or clock. Inputs are events with the moment they happened (`contracts::time::Now`), outputs are effects; every wait is a due moment the core names (`Core::next_due`) and the shell arms one timer for. | `tests/layers.rs` (`p1_pure_crates_do_no_io`) |
| P2  | LS-RS-4, LS-EVT-6 | One owner: the shell's one task owns the core; nothing locks it. Shared values are atomics or messages; every channel is bounded and a full one makes its sender wait (S6). `std::sync::Mutex`, `RwLock`, unbounded channels and `tokio::time::interval` are refused. | clippy `disallowed-*` (`clippy.toml`) |
| P3  | LS-TYPE-1, LS-TYPE-2, LS-TYPE-3, LS-TYPE-5 | Illegal states are unrepresentable: ids are newtypes parsed at the edge, a handshake and a session's life are typestate or a closed enum, our enums are matched exhaustively; no kind is a string. | clippy `wildcard_enum_match_arm`, **review** |
| P4  | LS-ERR-1, LS-ERR-2, LS-ERR-3, LS-GATE-5 | Errors are typed (`thiserror`) at every crate's edge and carry their cause; no `unwrap`, `expect`, `panic!`, `todo!` or `unreachable!` in working code (tests may). A lint is set aside only in place, `#[expect(..., reason = "...")]`. | clippy (workspace lints) |
| P5  | LS-SEC-3 | No `unsafe` (`forbid`), but in two modules, each the one wall before a foreign library's raw bindings. `crates/vt/src/ghostty.rs` and its folder, the adapter of the terminal library (libghostty-vt, a C library linked statically, 2026-12-06: a terminal's screen kept by the daemon for every client needs a terminal emulator, and this one is the fastest the desktop measured). `crates/os/src/windows.rs` and its folder, the Windows side of the system (2026-12-07, LXD-035: what the daemon needs of Windows, an access list only its owner is on, a job object that holds a process tree, a pseudo console, a named pipe made with that access list, has no safe call in std, tokio or a maintained crate; std and tokio take a pipe's access list and a console only as raw pointers). The crates `vt` and `os` deny `unsafe` and allow it on that module alone; every `unsafe` block there says why it holds (`// SAFETY:`), and no raw type leaves it: the rest of `vt` sees only its port (`vt::Engine`), the adapters' Windows sides only safe types (`localixd_os::windows::{job, process, pipe, console}`). On Unix, process groups, signals, terminals and file modes go through `std` and rustix's safe calls, in the system's modules alone (R6). A measured need for `unsafe` anywhere else is a change to this rule first. | rustc `unsafe_code = "forbid"` (`"deny"` in `vt` and `os`); `tests/layers.rs` (`p5_unsafe_only_in_the_terminal_adapter_and_the_windows_system`) |
| P6  | LS-DEP-1, LS-DEP-2, LS-DEP-3, LS-DEP-5 | Dependencies are pinned exactly (D7), vetted for licences, advisories and sources, and none unused. A new one names the alternative and why it lost, with a source, in the change that adds it. | `cargo deny check`, cargo `unused_dependencies` |
| E5  | LS-EVT-1 | Nothing learns or repairs state by asking on a period: no interval, sweep, self-rearming timer or sleep loop. Work starts from an event, from one timer for one known due moment, or from a read at use. Drawing is not asking: a command run in a terminal may redraw its progress on a frame timer (a spinner's next frame), only while that command runs and only when a person watches a terminal; it learns nothing by it. | clippy `disallowed-methods` (`std::thread::sleep`, `tokio::time::interval*`), `notify::PollWatcher` refused |

## The daemon (D)

The daemon's contract with clients and harnesses. (There is no D2: layers are R1-R6.)

| Id  | Lab id | Rule | Checked by |
| --- | ------ | ---- | ---------- |
| D1  | LS-ARCH-2 | No crate names a harness. The daemon has none of its own: every harness is a person's data (an agent added from the ACP registry, an entry of `harnesses.toml`, one found on PATH), and what the daemon does for one (how to run it, its usage by `limits`, its subagents by `subagents`) it reads from that harness's definition. A harness id is an opaque string to route and filter by; nothing branches on one. A new harness is data, never a change in a crate or a client. The one list that names agents is data too, `crates/registry/data/adapters.json`: the registry entries that are an ACP adapter for an agent installed on its own, each with that agent's command and the adapter's npm package, which the registry does not say, and the `limits` and `subagents` the daemon reads of it, given to the installed or found definition of that id that has none (`adapters::ruled`); the daemon installs such an adapter when the agent is on PATH (`warm.rs`), so a person who has the agent starts with its harness ready. A new adapter is a line there, never a branch. Working code under `crates/*/src` never says `claude`, `codex`, `anthropic` or `openai`, in any case; a test's data (a harness a person added, a grant naming it) may, and a package manager's folder is not a harness. | `tests/layers.rs` (`d1_no_crate_names_a_harness`) |
| D3  | LS-EVID-6, LS-TYPE-3 | The core speaks ACP v2, exactly, and one model of it. ACP v1 is spoken at the edge only, by the pure translator `acp1`, per connection, in the shell's one place each way (`crates/localixd/src/versions.rs`, `adapters/wire.rs`): the version is negotiated by v2's rule (the highest supported at or below the one asked; a client asking 1 is answered 1, one asking 2 or more is answered 2, one asking 0 is answered `-32022` with `supported: [1, 2]`); the daemon asks a harness 2 and drives one answering 1 through the translator, and one answering any other is not started and reads `unsupported`. A v1 party is never sent a message its schema rejects and no request is dropped unanswered: what v1 cannot say is answered `-32601`/`-32602` or left out and logged (`docs/versions.md`). What we add is only under `_meta` keys `ai.localix/*` and methods named `_ai.localix/*`. Every method, update kind, capability, content type and enum of v2 is decided in `crates/contracts/src/protocol/`. A client's types, method tables and decoders come from the same two schemas, ACP v2's (`crates/contracts/schema/acp-sdk/schema.unstable.json`) and ours (`ai.localix.schema.json`): the SDK's `sdk/src/generated/` is flowapi's output from them for the client side (`bun run gen` in `sdk/`), committed and never edited by hand, and its version is the daemon's. `ai.localix.schema.json` has the form of ACP's own schema, so one generator reads both: `x-methods` by the side that handles each method (`agent`, `client`), `x-side` and `x-method` on each method's shapes and on no other, and in `x-meta` each key's places with the types that carry it (`in`, a type of either file); `crates/contracts/tests/fixtures/README.md` has the form. | `crates/contracts/tests/protocol.rs`, `acp_drift.rs`, `schema_form.rs`; `crates/acp1` tests (each mapping, proptests, fuzz); every message of `tests/conformance.rs` against the official schema of its connection's version; `sdk`: `bun run check:generated`, and every daemon message of the v2 traces read through the SDK's decoders (`sdk/tests/traces.test.ts`) |
| D4  | LS-SEC-1, LS-ARCH-5 | `_meta` crosses by rule, in one place. Between a client and a harness, either way, and from one client to the others watching a session, only trace keys cross, at any depth; `ai.localix/*` keys are the daemon's alone, added after. The cut is made in `crates/core/src/access/boundary.rs` and nowhere else. | `crates/core/tests/boundary.rs` |
| D5  | product rule | Sessions stay with the agents. History is read from the harness, never copied to disk. The daemon stores only its id map, the titles people gave, the models people starred (one list of model values for every client, in the order starred, at most 200), the person's settings (one map of keys to JSON values every client reads and sets, never read by the daemon, at most 256 keys of at most 16 KiB each), the projects the person opened (one list for every client: each root's path, its pin, when it was last opened and whether it held `.git`; at most 100, 32 of them pinned) and each harness's last options, slash commands (per folder, bounded), sign-in methods and plan windows (S8). What it keeps of a session's live stream to resume a client from its cursor is in memory, bounded, and gone with the daemon. | **review** (`crates/contracts/src/store.rs` is all the store holds) |
| D6  | product rule | A turn ends only by `session/cancel`. A client going away never cancels it; a question waits for a watcher. Only the harness process ending fails a turn, and then its questions are cancelled and the session opens again in a new process on its next use. | `crates/core/tests/turns.rs` |
| D7  | LS-DEP-2, LS-DEP-4 | Fresh versions. Every dependency is the latest release when added, pinned exactly (`=x.y.z`, a git dependency by revision), raised in its own change; the toolchain is `rust-toolchain.toml`'s, exact. | **review**; `Cargo.lock` with `--locked` everywhere |
| D8  | LS-EVID-1, LS-PERF-4 | Numbers from the bench. A figure quoted anywhere comes from a results file in `benches/results/`. | **review** |
| D9  | LS-TYPE-3 | One contract, one version, and a newer daemon serves the clients before it. A connection speaks the client's protocol number while it is from `OLDEST_CLIENT_PROTOCOL` to `LOCALIX_PROTOCOL` (`contracts::meta::spoken`), and the SDK works with a daemon from `OLDEST_DAEMON_PROTOCOL` to its own; a new method, optional field or value of an open enum raises no number. A change a client must follow raises `LOCALIX_PROTOCOL` and leaves `OLDEST_CLIENT_PROTOCOL` at most the last release's for one release; any change to the contract (`meta.rs`, the two schemas) raises the version above the last release's, so a client installs the daemon of its SDK's version and two contracts never share one. | `crates/contracts/tests/schema.rs`, `crates/core/tests/protocol.rs`, `sdk/tests/handshake.test.ts`, `scripts/version-check` |

## Migrations of the store (M)

What D5 keeps lives in one SQLite file, `daemon.db`, whose format is `STORE_VERSION` in
`pragma user_version`. A machine's file is carried forward from one release to the next, never
refused for being older (owner, 2026-12-07). The runner is the store adapter's own
(`crates/store/src/schema.rs`, `migrate.rs`, `steps.rs`, `backup.rs`); how to add a step and its
fixtures is in `crates/store/tests/fixtures/README.md`.

| Id  | Lab id | Rule | Checked by |
| --- | ------ | ---- | ---------- |
| M1  | product rule | Forward only, append only. `steps.rs` holds the baseline (version 5, what localixd 0.1.0 to 0.6.1 wrote, `OLDEST_VERSION`) and one step per version after it, each keyed by the version it produces, one apart; `STORE_VERSION` is the last step's. A change to the format is a new step at the end. There is no down step: going back is the copy (M6). | `crates/store/src/steps/tests.rs` |
| M2  | product rule | A released step is immutable. `crates/store/migrations.lock` holds the SHA-256 of the baseline's and every step's SQL text; an entry that changes or goes fails the test, and a new step appends its line (the test prints it). A mistake in a released step is put right by a new step. | `crates/store/src/steps/tests.rs` |
| M3  | product rule | One path to the schema. A new file is the baseline and then every step, through the same runner an old file takes, so a fresh file and a migrated one are equal by construction. The current schema is recorded in `crates/store/tests/fixtures/schema-current.sql` (`sqlite_schema` without page numbers, ordered); a new file, the recorded current file and every migrated past file equal it. It changes only with a new step, in the same change. | `crates/store/tests/store/golden.rs`, `migrations.rs` |
| M4  | product rule | One transaction per step. A step's SQL and its `pragma user_version` run in one `BEGIN IMMEDIATE` transaction in which the version is read again under the write lock, and a step already taken is skipped: two daemons opening one old file migrate it once. A step that fails is taken back whole and the file stays at the version before it. A step sets no version of its own. | `crates/store/src/migrate/tests.rs`, `tests/store/migrations.rs` |
| M5  | LS-ERR-4 | A file the daemon cannot read is refused untouched, byte for byte. A version above `STORE_VERSION` is refused naming the file's version, this daemon's and "Update localixd" (`Error::Newer`, the port's `StoreError::Newer`); one no release wrote (1 to 4, or negative) is refused saying so (`Error::Unknown`). | `crates/store/tests/store/migrations.rs` |
| M6  | product rule | A copy first. Before the first step, a file that holds rows is copied whole by `VACUUM INTO` to `daemon.db.bak-v<from>-<unix seconds>` beside it (`-2`, `-3`… when the name is taken; claimed with `create_new`, never overwritten), 0600 (S4) and synced; a copy that cannot be made stops the migration with the file as it was. The shell logs `store.migrated` at `warn` with `from`, `to` and the copy's path. The daemon deletes no copy: it cannot know when the person no longer needs to go back, the format changes rarely, and a copy is the size of the file. | `crates/store/src/backup.rs` tests, `tests/store/migrations.rs` |
| M7  | product rule | A table that changes beyond what `alter table` adds is rebuilt by SQLite's twelve steps: a new table under a new name, the rows copied, the old one dropped, the new one renamed, its indexes, triggers and views made again, in a step of kind `Rebuild`. The runner sets `foreign_keys` off before that step's transaction and back as it was after, and runs `foreign_key_check` and `quick_check` before the commit; either finding something takes the step back (`Error::Check`). No step writes `sqlite_schema` or `schema_version`. | `crates/store/src/migrate/tests.rs` |
| M8  | product rule | A step's data change is SQL over the file alone: no network, no other file, no clock, no Rust reading anything outside; bounded by the rows the file holds; and written so that running it twice leaves what running it once did (`where` guards, `insert or ignore`). What the daemon can learn again (a harness's facts, a cache) is not converted: the step drops it and the daemon fills it again. | **review** |
| M9  | product rule | Every version that was ever current has a recording: `crates/store/tests/fixtures/past/v<N>.db` with its `.sql` and the `.json` it reads back as; the current one is `recorded-format.*`. Each past file opens migrated to the current schema with every session, title and harness fact of its JSON, a copy beside it, and a second open does nothing. A new step first moves the current recording into `past/`, then records the new one by hand. | `crates/store/tests/store/migrations.rs` (`every_version_once_current_has_a_recording`) |

## Security (S)

The daemon runs as the person and reaches their files and the agents they added. What it accepts
is decided here, not by the harness and not by the client.

| Id  | Lab id | Rule | Checked by |
| --- | ------ | ---- | ---------- |
| S1  | LS-SEC-4 | Access is per device, per call. Every connection names a device by its credential (the Unix socket is `local`; a token, a ticket or a browser's key names its device), and every request passes the gate (`crates/core/src/access/`) against that device's grant in `access.toml`, read anew each time. A device without `mcp.local` may not name a stdio MCP server or one at a loopback or private address; one without `agents.login` may not sign a harness in. Updates and questions reach only devices that may read or answer them. A refusal is `-32003` with its reason. | `crates/core/tests/access.rs`, `access/props.rs`, `route.rs` |
| S2  | LS-SEC-1 | Folders are real. A session's folder, a list's filter and a files or git root is an absolute path to a folder that exists; the harness gets its real path; the daemon's own folder is nobody's. Anything else is `-32602`. | `crates/core/tests/access.rs`, `outside.rs` |
| S3  | LS-SEC-1, LS-SEC-5 | A harness gets only what it is given. Its command is literal arguments, never a shell; its environment is the base set plus the names its definition passes; the daemon offers it no file system and no terminal of a client. Each harness is a process of its own, in its own process group, stopped as a group with everything it started; every probe has a deadline. | `crates/localixd/tests/orphans.rs`, `harnesses.rs` |
| S4  | product rule | The daemon's files are the owner's alone. Its folder is 0700 (narrowed when wider, refused when another user's); the store, the socket, the keys, the tokens and the logs are 0600. One `serve` holds a folder. The store refuses a schema newer than it knows, untouched (M5), migrates an older released one with a 0600 copy kept (M6), and a damaged entry reads as nothing known. | `store`, `fs` and `localixd` tests |
| S5  | LS-SEC-1 | Icons are inert. A harness icon is a standalone SVG with no script, style, foreign object, event attribute or outside link; clients draw it as an image. | `crates/config/tests/config/icon.rs` |
| S6  | LS-EVT-6, LS-PERF-3 | Everything is bounded: a message (32 MiB from a client, 64 MiB from a harness), each session's stream and all of them together, how far behind a client may read, a request's head, every wait on a harness but a turn (a deadline that ends the wait even when the harness ignores the cancel), restarts of a harness that keeps ending, an archive's bytes and entries before it is unpacked, the log files. | `crates/transport` and `crates/core` tests; clippy refuses unbounded channels |
| S7  | product rule | The log stays on the machine. It holds ids, names, numbers and a harness's own last error lines, never a prompt or a reply the daemon carries; a field named like a secret is written `[redacted]`. | `crates/localixd/src/log.rs` tests |
| S8  | product rule | Usage is the harness's own word, and sign-ins stay where they are: in its stream, the `_meta` it sends (D4), or from its own program asked over stdio (its literal argv and the base environment, S3; bounded, one deadline, S6), at the places its definition's `limits` name. The daemon never reads a credential, keychain, auth file or provider endpoint to learn it, takes only a plan window's percent and reset moment, and passes nothing else of it on. A harness without `limits` has no usage. | `crates/core/tests/usage.rs`, `usage/props.rs`, `usage/asked.rs`, `crates/localixd/tests/usage.rs`, `crates/localixd/src/asks.rs` tests |

## Evidence (V)

A claim about behaviour or speed is shown by a check, never assumed.

| Id  | Lab id | Rule | Checked by |
| --- | ------ | ---- | ---------- |
| V1  | LS-EVID-3 | Every state machine (sessions, the book and tail, the index and list, asks, access, the link, the account's sign-in, the account's trust log and its enrolment, the Noise channel, watch folding, a terminal's viewers and frames) has proptest properties against a simple model of it, seeded so a failure repeats. | `cargo test` |
| V2  | LS-EVID-5, LS-CORE-6 | The async edges are simulated deterministically: the core fed a seeded script of inputs and interleavings, the shell run on tokio's paused clock with fake ports (`testkit`; the account's keeper with a fake issuer, `crates/localixd/src/account/sim.rs`); one seed replays one run exactly. | `cargo test` |
| V3  | LS-EVID-6 | Conformance: each case drives the daemon as a client does, checks every message against the official ACP schema of its connection's version (v2, or stable v1 for a v1 client or harness) by its method's type, and compares the whole conversation with its recorded trace (`crates/localixd/tests/conformance/traces/`). Keys are compared in the order of their names (`crates/conformance/src/trace.rs`), messages and array items in order. A trace changes only with the behaviour it records, in the same change. | `tests/conformance.rs`, `cli.rs`, `link.rs`, `listen.rs` |
| V4  | LS-EVID-6 | Wire formats are held to recorded vectors byte for byte: the Noise handshakes and transport (`crates/e2e/tests/vectors.rs`), sealed frames, pairing codes, fingerprints, the device's proof to the relay (`crates/e2e/tests/fixtures/interop.json`, `proof`), the account's trust log's entries and its enrolment's commitment, transcript and code (`crates/trust/tests/fixtures/vectors.json`, listed in `docs/trust.md`). | `cargo test` |
| V5  | LS-EVID-4 | Every parser of outside input has a fuzz target (`fuzz/`, cargo-fuzz): ACP lines, the v1 translator each way, the harnesses' session files, sealed frames, the TOML and JSON configuration, a harness's usage words and its program's answers, a program's output to its terminal's screen (the engine and its frames, `vt_screen`), the account issuer's answers, its ID tokens, a browser's return to the loopback port and `account.json` (`account_*`), the relay's text frames and its list of the account's machines (`relay_text`, `relay_machines`), the account's trust log: its entries, the relay's pages and answers, the enrolment's frames and the heads a stream's first payloads carry (`trust_entry`, `trust_relay`). | `scripts/fuzz` (nightly, by hand) |
| V6  | LS-EVID-5 | Every structure shared between tasks or threads is checked with loom. | from the change that adds one |
| V7  | LS-PERF-1 | The hot paths have criterion benchmarks with budgets, and a change that makes one slower than its budget fails: a session's tail opened, a list page from the index, a frame sealed and opened, an update appended to the book, a line parsed, a program's output to its terminal's frame. | `cargo bench`; `scripts/check` runs each once |
| V8  | LS-PERF-2, LS-PERF-4, LS-PERF-5 | Memory, binary size and start time are measured by `benches/compare.sh` against budgets in `benches/compare-budgets.json`; results are kept in `benches/results/` (D8). | the bench |

## Conventions (C)

| Id  | Lab id | Rule | Checked by |
| --- | ------ | ---- | ---------- |
| C1  | LS-DOC-7 | English only in code, comments, docs and commits; no outside project we took ideas from is named. | **review** |
| C2  | LS-REPO-1 | No source file over 300 lines of working code; split by responsibility. | `tests/layers.rs` (`c2_no_source_file_is_over_300_lines`) |
| C3  | LS-DOC-3, LS-RS-3 | Every source file opens with `//!` saying what it is and why; every public item is documented; comments say what a thing is and why. | rustc `missing_docs`, `unreachable_pub`; **review** for headers |
| C4  | LS-REPO-2 | A function at most 80 lines; small enough to read whole. | clippy `too_many_lines` (`clippy.toml`); **review** for complexity |
| C5  | LS-DOC-5, LS-GATE-9 | Conventional Commits; a behaviour change updates `README.md` and adds an entry under `[Unreleased]` in `CHANGELOG.md` (Keep a Changelog). | **review** |
| C6  | LS-GATE-1, LS-GATE-3, LS-GATE-4, LS-GATE-8 | One entry point, `scripts/check`, for hand, hooks and CI; the hooks (the repository's `lefthook.yml`, on what is staged or pushed under `localixd/`) and CI call it and nothing of their own. Never `--no-verify`. | `../.github/workflows/localixd-ci.yml`, `../lefthook.yml` |
| C7  | LS-SEC-2, LS-SEC-6 | No secret in a commit; workflows pin actions by commit and read only unless a job needs more; a secret's value is never printed. | CI `secrets` (gitleaks); actionlint, **review** |

Tests sit as Rust has them: unit tests in a `#[cfg(test)] mod tests` at the end of their module,
integration tests in the crate's `tests/`. LS-EVID-2 and LS-REPO-3 ask for `x_tests.rs` beside
the file; this repository does not meet them yet.

## Rust practice (binding)

The workspace's `rust-skills` rules, by id, that every change follows; the lints enforce what they
can. Ownership: `own-borrow-over-clone`, `own-slice-over-vec`. Errors: `err-thiserror-lib`,
`err-result-over-panic`, `err-no-unwrap-prod`, `err-source-chain`, `err-lowercase-msg`,
`err-doc-errors`. Memory: `mem-with-capacity`, `mem-reuse-collections`, `mem-zero-copy` (where a
profile says so: `anti-premature-optimize`, `perf-profile-first`). API: `api-parse-dont-validate`,
`api-newtype-safety`, `api-typestate`, `api-must-use`. Async: `async-no-lock-await`,
`async-spawn-blocking`, `async-bounded-channel`, `async-cancellation-token`,
`async-joinset-structured`, `async-cancel-safety`, `async-fn-in-trait`. Numbers:
`num-overflow-explicit`, `num-cast-try-from`. Types: `type-newtype-ids`, `type-enum-states`,
`type-no-stringly`, `pat-exhaustive-enum`. Serde: `serde-deny-unknown-fields` (our configuration),
`serde-rename-all`. Observability: `obs-tracing-over-log`, `obs-structured-fields`,
`obs-no-sensitive-data` (with S7, S8), `obs-library-facade` (only the app installs a subscriber;
the pure crates log through effects, not `tracing`). Tests: `test-proptest-properties`,
`test-tokio-async`, `test-fixture-raii`, `test-loom-concurrency`, `test-criterion-bench`.
Structure: `proj-lib-main-split`, `proj-workspace-deps`, `lint-workspace-lints`. One deliberate
difference: release builds keep `panic = "unwind"` (a panicking task is contained and logged, not
every session ended), against `perf-release-profile`'s `abort`.

## Checks

| Command | What |
| ------- | ---- |
| `scripts/check --fast` | shellcheck, fmt, clippy (pedantic, `-D warnings`), the layer rules; seconds on a warm build |
| `scripts/check` | everything, CI's set: the fast checks, every test, every bench once in criterion's test mode (`cargo test --benches`: a broken fixture fails, the budgets are `cargo bench`'s), `cargo deny check`, `scripts/notices --check`, `scripts/install-test`, the SDK's `bun run check` (bun on PATH) |
| `scripts/check --only a,b` | named checks: `shell`, `fmt`, `clippy`, `layers`, `test`, `benches`, `deny`, `notices`, `install`, `sdk`, `version` |
| `bun run check` in `sdk/` | the SDK's own gate (`scripts/check --only sdk` runs it): oxfmt, oxlint, `check:generated`, `typecheck` (with the type tests and the core without platform types), `bun test` |
| `bun run gen` in `sdk/` | writes `sdk/src/generated/` from the two schemas and its `package.json` version from `Cargo.toml`; `--check` (`check:generated`) fails when they differ. Takes `@localix-ai/flowapi` at the exact version in `sdk/package.json` |
| `cargo test -p localixd --test layers` | one target; also `--test conformance`, `-p localixd-e2e --test vectors` |
| `scripts/install-test` | `install.sh` against signed releases in a local folder, no network |
| `scripts/notices` | rewrites `THIRD_PARTY_NOTICES.txt` from `Cargo.lock`: a dependency change commits it (P6) |
| `scripts/npm-pack <version> <dir> [<out>]` | the npm packages of a release: its signature and sums checked, then five tarballs (`localixd-npm.yml`) |
| `scripts/npm-smoke <version> <out>` | those tarballs installed with no registry and run: `npx localixd --version`, `acp --embedded` |
| `scripts/lab-packages CMD:PKG ...` | in a workflow on the lab's runners: the programs their image lacks, from Ubuntu's archive over HTTPS, only those missing |
| `scripts/release-notes <version>` | prints the version's `CHANGELOG.md` section: the release's check and its GitHub release notes (C5) |
| `scripts/fuzz [SECONDS]` | every fuzz target in turn (nightly) |

The toolchain is `rust-toolchain.toml`'s. CI (`localixd-ci.yml` in the repository's `.github/workflows/`) runs `scripts/check` on
Linux and macOS with cargo-deny 0.22.2, cargo-about 0.9.3 and shellcheck 0.11.0. A release is a
tag `localixd-v<version>` matching `Cargo.toml`'s version (`localixd-release.yml`,
`docs/development.md`, "Release"); `install.sh`'s `RELEASE_KEY` is the public half of the
`LOCALIXD_RELEASE_KEY` secret, and the release refuses to sign with any other.

CI and the release's gate install bun pinned by commit (C7), so `scripts/check` runs `sdk` there
too. A release publishes the SDK at its version from `sdk/` (`localixd-npm.yml`, after the daemon's npm
packages, with provenance); a ref whose `sdk/package.json` has another version publishes none.
