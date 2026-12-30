# Development

How the daemon is put together, the checks a change passes, the live check against real agents,
and how a release is made. The rules every change follows, by id, are in
[`AGENTS.md`](../AGENTS.md); building from source is in the
[README](../README.md#building-from-source).

## How it is built

```text
crates/
  contracts    0  ACP v2 (the official schema crate), the `_ai.localix/*` contract, ids, ports
  core         1  the sans-IO core: sessions, streams, the index and list, asks, access, due moments
  link         1  the link to the relay as a state machine: dials, backoff, silence, spares
  account      1  the Localix Account sign-in as a state machine: OIDC, PKCE, device grant, renewal
  e2e          1  Noise IK and XXpsk3, sealed frames, pairing codes, fingerprints, the device key
  channels     1  many channels in one end-to-end stream: frames, credit, records' order, messages
  trust        1  the account's trust log: entries, their rule, sync and standing; the enrolment's code
  files        1  paths kept inside a root, search ranking, watch folding
  git          1  what to ask git and what its answers mean
  registry     1  the ACP registry: entries, what each becomes here, detection over a snapshot
  harness      1  a harness definition as data, and the checks every one is held to
  config       1  harnesses.toml, access.toml, daemon.toml and the rest, parsed and merged
  acp1         1  ACP v1 spoken for the core's v2, per connection: a v1 client's, a v1 harness's
  acp          2  the JSON-RPC edge: a client's connection served, a harness's driven, raw
  transport    2  the local socket (Unix socket, named pipe), the TCP port, stdio, the relay's sockets
  store        2  SQLite
  fs           2  bounded reads, private atomic writes, FSEvents, inotify or Windows watches, one hub
  process      2  process trees, terminals and the process table; git and version probes
  http         2  the relay's machines and log, the registry, npm packages and the issuer over HTTPS
  speech       2  a text spoken: the nets of a voice, computed
  voice        2  a voice heard: the recogniser, its models, a Mac's microphone (feature `voice`)
  os           2  the system under the adapters: private files, the person's places, their shell
  localixd     3  the command line, the shell that drives the core, the assembly
  testkit      -  deterministic simulation and fakes (tests only)
  conformance  -  black-box runs, the relay in process and a fake issuer, the live check `live`
benches/        criterion budgets for every crate (V7), and `compare` (V8)
fuzz/           cargo-fuzz targets, a workspace of its own (V5, nightly); `scripts/fuzz [SECONDS]`
sdk/            `@localix-ai/localixd-sdk`, the TypeScript client, generated from the two schemas (D3)
sdk-rust/       `localixd-sdk`, the Rust client, generated from the same two; a workspace of its own
```

The number is the layer (`AGENTS.md`, R1-R8): dependencies point inward only, the pure layers do
no I/O, and `crates/localixd/tests/layers.rs` checks both on every manifest and source. Inside a
crate it holds the modules too (R7, R8): the core's by their own table, the others to no new cycle.

Which system the daemon runs on is decided at the bottom alone (R6). A port names what an adapter
needs of the system and has one implementation per system, chosen once where the port is
composed: `os` holds those every adapter shares (`PrivateFiles`, `CheckedPaths`, `Places`, `Shell`), and an
adapter keeps its own in an `os` module beside its code (`process`: `ProcessTree`, `Processes`,
`Pty`; `transport`: `Endpoint`; `fs`: what its watch backend does; `voice`: `Microphone`; `speech`: `Multiplies`). There are two: Unix (macOS and
Linux) and Windows. On Windows the daemon's files and folders are its owner's alone by an access
list that names only them; a process tree is a job object (a child starts suspended, is put in its
job, then runs; it is asked to end by a Ctrl-Break to its process group and ended with the job,
and a job ends with the daemon however the daemon ends); a terminal is a pseudo console, whose
process in front is read best effort as the newest process of the program's tree; the local
socket is a named pipe only its owner may open and no other machine may reach, which a file at
the socket's path names; `stop` knocks on a pipe the daemon listens on; and the person's shell is
PowerShell made to say its marks. A pipe instance takes one client, so the Windows endpoint keeps
one listening at all times and queues the connected ones until they are accepted, as a socket's
backlog does. Not ported yet, both above the ports: a session's folder, which the access rules read
as a Unix path, and the machine's facts (`crates/localixd/src/machine.rs`, `/proc` or `sysctl`),
so on Windows the daemon starts, answers and stops but opens no session and links no machine.
All of Windows' raw calls are in `crates/os/src/windows/`
(P5); the adapters' Windows sides are made of its safe pieces. Each port has a contract suite
that names no system, so it runs unchanged against each: `crates/os/tests/contract/`, `crates/localixd/tests/process_ports.rs`
(with the test kit's plain program, `test-program`, in place of a shell) and the socket cases of
`crates/transport/tests/transport/main.rs`. The core
is one state machine, `Core::on(now, input)`: given what happened and when, it returns what to do
as effects in order (`crates/core/README.md`). The shell (`crates/localixd/src/shell.rs`) is the
one task that owns it: it takes inputs from a bounded mailbox, arms one timer for the moment
`Core::next_due` names, and hands each effect to the adapters. Each connection's frames pass its
wire there (`crates/localixd/src/versions.rs`): the ACP version it negotiated, and for v1 the
translator, so the core sees v2 alone.

## Checks

```sh
scripts/check          # shellcheck, fmt, clippy, the layer rules, every test, every bench once,
                       # cargo deny, the notices, the install test, the SDK (bun on PATH)
scripts/check --fast   # shellcheck, fmt, clippy, the layer rules
scripts/check --only install,deny
```

The daemon is the folder `localixd/` of the localix-code repository, and its workflows are in
that repository's root `.github/workflows/` (GitHub reads them nowhere else), named
`localixd-*.yml`; each runs its steps in `localixd/` and starts only for a change under it.
No workflow runs the checks: `scripts/check` is run by hand, with the pinned toolchain,
cargo-deny 0.22.2, cargo-about 0.9.3, shellcheck 0.11.0 and bun, before a change is called done
and before a tag; the pre-push hook runs its fast part and scans the pushed commits for secrets. Here, `scripts/notices` takes cargo-about 0.9.3 from PATH, else
installs it once into `target/tools`; `scripts/check` takes cargo-deny, shellcheck and bun from
PATH. The SDK is a member of the repository's Bun workspace: `scripts/check` installs its
packages at the repository's root when `sdk/node_modules` is missing.

`bun install` at the repository root installs its git hooks (`lefthook.yml`); for changes under
`localixd/` they run `scripts/check --fast`. Every check by name, and the single test targets
worth running alone, are in `AGENTS.md`, "Checks".

## The contract and conformance

The wire the daemon speaks is held by three files: the official ACP v2 schema
(`crates/contracts/schema/acp-sdk/schema.unstable.json`), the stable v1 schema
(`crates/contracts/schema/acp-sdk/v1.schema.json`) and the extension's own,
`crates/contracts/tests/fixtures/ai.localix.schema.json`. The conformance cases
(`crates/localixd/tests/conformance.rs`) drive the daemon as a client does, check every message
against the schema of its connection's version and compare the whole conversation with its
recorded trace in `crates/localixd/tests/conformance/traces/` (V3 in `AGENTS.md`).

The extension's schema has the form of ACP's own (`crates/contracts/tests/fixtures/README.md`),
so the SDK's `src/generated/` is generated from the two v2 files together (`bun run gen` in
`sdk/`, D3). A change to either schema regenerates it in the same change; `check:generated`
fails otherwise. The SDK's tests read every message the daemon sent in the v2 traces through its
decoders, so a trace that changes is checked against the client too.

Every fenced `json`, `jsonl` and `toml` example in the docs (`docs/`) names in its info string what it is
(`json acp-v2`, `jsonl acp-v1`, `json localix <shape>`, `json link <shape>`,
`json interop <pointer>`, `toml harnesses`, `toml daemon`, `toml access`) and is checked as that by
`cargo test -p localixd-conformance --test docs`. An example that does not hold fails the test.

## The live check

`live` runs the daemon with a person's own harnesses the way a client does, and says what it saw
on the wire. Per harness, on a daemon of its own: `initialize`, `session/new` naming the harness,
the model chosen by value (a select whose options may be grouped), the thought level set to its
first value when there is one, a reply prompt, a prompt to create `hello.txt` with each permission
answered by its allow-once option, the file checked, `session/list` of the work folder,
`_ai.localix/usage/list`, `session/close` and `session/resume`. Every request is a typed value of
the ACP v2 SDK or of `crates/contracts`, every answer is parsed into its type, and every message,
both ways, is checked against the official v2 schema by its method's type and against
`ai.localix.schema.json`; a mismatch or a parse failure is a finding with its message, never a
stop. It measures each step, the first chunk and end of each turn, and the resident memory of the
daemon and of the harness processes it started, idle, after the session and after the turns.

```sh
cargo build -p localixd -p localixd-conformance --bins
target/debug/live --home ~/.localixd --work ~/scratch \
  --harness claude-acp=<model value> --harness codex-acp=<model value>
```

`live --only list --home <folder>` is the cheap run for the session list: `initialize`,
`_ai.localix/harnesses/list`, one `session/list`, a wait of at most 30 s until
`_ai.localix/sessions/pending` names nothing still read, and a second list that must name nothing
pending. It starts the harnesses to read their lists but sends no prompt, so it spends no plan;
it prints what it saw (the harnesses' states, what was pending, the reads that failed, the
findings) as JSON and writes no file. `LOCALIXD_LOG=debug` shows the daemon's log on stderr.

`--acp 1`, with either run, makes the client a stable ACP v1 one: it initializes with the v1 SDK's
types, holds every message to `v1.schema.json`, and takes a prompt's `{stopReason}` answer as the
end of its turn; the default is 2.

`--harness` repeats; `--out` changes where results go (`benches/results/` by default) and
`--daemon` which `localixd` runs (the one beside `live`, else PATH's). It writes
`<stamp>-live.json` and `<stamp>-live.md` (machine, versions, models, the table, the findings;
each harness's name and version as `_ai.localix/harnesses/list` tells them once it runs, its
version found by a version call or else the one it gave in its own `initialize`)
and exits 0 with no findings, 1 with findings. A run costs the harnesses' own usage, so it is run
by hand, never by `scripts/check`; `crates/localixd/tests/live.rs` runs the same scenario on the
test kit's fake agent and finds nothing.

## Release

Before the tag, whoever releases localixd brings the entry of `localix-cli` in
`crates/registry/data/extra.json` to that program's latest published release (its version, its
archives' addresses and their digests from the release's `SHA256SUMS`), until the public registry
lists it.

`localixd-release.yml` (in the repository's root `.github/workflows/`) runs on a tag
`localixd-v<version>`, whose version must be `Cargo.toml`'s `[workspace.package]` version, and `CHANGELOG.md` must have a `## [<version>]` section with notes
(`scripts/release-notes <version>` prints it). It runs the gate, builds, signs, packs the npm
packages and installs both, then publishes in four places:

- https://dl.localix.ai (the R2 bucket `localixd-releases`): `localixd/<version>/` first, then
  `install.sh` at the root and `localixd/latest`. This is where `install.sh` reads from. A version
  already released is never replaced.
- A build attestation for every file of the release (`actions/attest-build-provenance`): a signed
  statement, kept by GitHub, of the workflow run and the commit that built it.
- The GitHub release `localixd-v<version>` of localix-code, with the version's `CHANGELOG.md`
  section as its notes and the files of the table below and `install.sh` attached. It is never
  marked Latest: the app's `install.sh` and its updater read the app's files from the
  repository's latest release, which stays the app's own `v*` one.

- npm, after the GitHub release (`localixd-npm.yml`, stage `publish`): the platform packages
  `@localix-ai/localixd-<os>-<arch>`, each holding one executable as it was signed, then
  `localixd`, the launcher that takes them as optional dependencies at the same version, then the
  client SDK `@localix-ai/localixd-sdk`, built from `sdk/` of the ref the run publishes from when
  its version is the release's. Each is published with provenance (`npm publish --provenance`).
  A version npm has already is left alone. The tarballs published are the ones the run packed
  and installed before the upload, unchanged.

GitHub attests in a private repository only on Enterprise Cloud, so while the repository is
private the attestation is skipped and the release goes out signed but not attested.

Run by hand with `publish` false (the default), the same workflow is a dry run that publishes
nothing: the gate, every build, the signing, the notarization and the install test run, and the
release is left in the run's `release` artifact for seven days. The upload, the attestation and
the GitHub release are three jobs (`publish`, `attest`, `github`) that run only on a tag, or on a
dispatch with `publish` true from the tag, each after the one before has passed. They are the only
jobs given the Cloudflare secrets, the right to attest and the right to write releases. The jobs
that build, sign, pack, install, upload, attest and publish each run on a machine GitHub makes
for that job alone (the Mac's build and install test may run on the virtual Mac the variable `MAC_RUNNER` names), never on the lab's runners, which share one host and its Docker among the jobs of
every repository: no workflow here takes the release key or the bucket's token there. The npm
packages are packed right after the signing (`npm-pack`: `localixd-npm.yml`, stage `pack`, which
runs `scripts/npm-pack`), on a dry run too, and the tarballs stay in the run's `npm` artifact.
One `install` job per machine (macOS, Linux x64, Linux arm64) then installs the release with
`install.sh` and the tarballs with `scripts/npm-smoke`, so a release waits for a
Mac only twice, for the build and for this. The upload to dl.localix.ai waits for every
one of them. The `npm` job, stage `publish`, runs only after the GitHub release, and its
publishing job is the only one that sees `NPM_TOKEN`.

```sh
gh workflow run localixd-release.yml --ref main -f publish=false -f version=0.1.0
```

`version` must be `Cargo.toml`'s. A dispatch with `publish` true uploads only from the tag of that
version (`--ref localixd-v<version>`); from anywhere else the check refuses it.

A version already at dl.localix.ai reaches npm without a new release: `localixd-npm.yml` run by
hand (no `stage`) downloads it, checks its signature and sums, packs, installs on macOS and Linux
and, with `publish` true from main or the version's tag, publishes. On a machine, the same with
the release's files in a folder:

```sh
gh workflow run localixd-npm.yml --ref main -f version=0.1.0 -f publish=true
scripts/npm-pack 0.1.0 <release-folder> <out> && scripts/npm-smoke 0.1.0 <out>
```

| File                                | What                                                                                    |
| ----------------------------------- | --------------------------------------------------------------------------------------- |
| `localixd-<version>-<os>-<arch>.gz` | the executable, `gzip -n`, for `darwin-arm64`, `linux-arm64`, `linux-x64` |
| `THIRD_PARTY_NOTICES.txt`           | the executable's own licence, where its source is, and that of every crate it links     |
| `SHA256SUMS`, `SHA256SUMS.sig`      | every file's SHA-256, signed with the release key                                       |

The macOS executable is built for Apple silicon alone (no Intel build since 2026-12-21), signed
with the Developer ID with the hardened runtime and the one entitlement it needs, the microphone
(`crates/localixd/macos/localixd.entitlements`; the reason macOS shows is inside the executable,
`macos/Info.plist`, put there by `build.rs`), and notarized; a bare executable holds no stapled ticket, so
Gatekeeper checks the notarization online. The Linux ones are linked statically against musl,
cross-compiled with cargo-zigbuild, so one file runs on any Linux, one job per target side by
side, each on an x64 machine of GitHub's with no crate, toolchain or object of another job's.
They link the terminal library
(libghostty-vt) built once per version of `ghostty-vt-sys` by `localixd-ghostty.yml`, run by hand
on main when Cargo.lock moves the crate: it puts the file at
`dl.localix.ai/ghostty-vt/<version>/` and prints the lines `crates/vt/ghostty-libs.txt` pins, and
`scripts/ghostty-lib fetch` takes it back checked against its SHA-256; with no pin for the
target and the version, the build compiles the library from source. Each build job runs the executable its
runner can before any secret is on the machine. `SHA256SUMS` is signed with
`ssh-keygen -Y sign` (namespace `localixd-release`) only by the key whose public half is
`install.sh`'s `RELEASE_KEY`, and verified before it is kept. `install.sh` then installs the
release from a local mirror on macOS, Linux x64 and Linux arm64, and on Alpine on each Linux
machine's own architecture.

A downloaded release is checked the way `install.sh` checks it: the signature of `SHA256SUMS`
against the release key, then each file against `SHA256SUMS`. Its build attestation is checked
with the GitHub CLI, against the repository that built it: localix-code for a release after
0.6.1, `localixai/localixd` for 0.6.1 and before, when the daemon was a repository of its own.

```sh
key="$(sed -n 's/^RELEASE_KEY="\(.*\)"$/\1/p' install.sh)"
printf 'localixd-release namespaces="localixd-release" %s\n' "$key" > signers
ssh-keygen -Y verify -f signers -I localixd-release -n localixd-release \
  -s SHA256SUMS.sig < SHA256SUMS
sha256sum --check --ignore-missing SHA256SUMS   # macOS: shasum -a 256 --check --ignore-missing
gh attestation verify localixd-0.7.0-linux-x64.gz --repo localixai/localix-code
gh attestation verify localixd-0.6.1-linux-x64.gz --repo localixai/localixd   # 0.6.1 and before
```

`THIRD_PARTY_NOTICES.txt` is written from the cargo graph by cargo-about 0.9.3 (`about.toml`, the
template `notices.tpl`) with `scripts/notices`: the `localixd` crate's dependencies for all four
targets, build and dev dependencies left out. The licences it may name are `deny.toml`'s
`[licenses] allow`, which `about.toml`'s `accepted` must repeat, and one exception by its crate's
name, `tinyasr` (GPL-3.0-or-later): it makes the executable's licence GPL-3.0-or-later, ours staying
MIT, and `scripts/check`'s `deny` holds a build without the feature `voice` clear of it. A change to the dependencies runs
`scripts/notices` and commits the file with it.
