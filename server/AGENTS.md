# AGENTS.md: server

The guide for any agent working in `server/`: Localix Code's server side, two bounded contexts
served by one unified binary (`code-server`). The relay joins a person's machines (`localixd`) to
their other devices, `docs/RELAY.md` its wire; the session service signs a browser in to Localix
Code and holds the account's tokens for the page at code.localix.ai, `docs/SESSION.md` its wire.
The two contexts share no crate except two context-free helpers: `shared-postgres` (migration
runner, schema check, pool) and `shared-jws` (compact RS256 JWS parsing with explicit
`TokenKind`). Both are composed in-process by `code-server` with no internal HTTP hop, separate
Postgres pools/roles (`code_app` and `code_session`), separate `/auth` (no CORS) and `/relay`
(CORS) routers, refresh leases fenced by `(lease_owner, lease_until, lease_epoch)`, and one
process per database (below, "One process"). A Cargo workspace of its own (its own `Cargo.toml`,
`Cargo.lock`, `rust-toolchain.toml` and `target/`), apart from the daemon's (`../localixd`). It
moved here from the private `localix-platform` on 2026-12-14: the relay is Code's alone, and the
daemon, the page and the relay now change in one repository. `docs/RELAY.md` and
`docs/SESSION.md` are binding; the acceptance tests, the socket tests and `tests/repo.rs` hold
them.

Each rule has an id here and the lab's id beside it (the Localix Lab Engineering Standard, `LS-`
ids, `standard/README.md` in the lab's workspace repository). Cite the id in a change it touches.

## Layers

Dependencies point inward only; the table is data in `tests/repo/map.rs` (LS-ARCH-1).

| Layer | Crates | What lives there |
| --- | --- | --- |
| core (`no_std`) | `relay-domain` | Rules with no I/O: the account a token names, admission (by the log or by the account), proof bytes, the trust log's rules, enrollment's limits, presence, the account's computers, stream pairing, guests' invites, the byte bucket and liveness |
| application | `relay-application` | Use cases over ports (traits it owns: the clocks, randomness, the token reader, the issuer's keys, the trust store): the gate, presence, the trust log (cached, compare-and-swap), enrollment, the account's computers and the pages' tickets |
| protocol | `relay-wire` | The wire read into types and answers written: the frames, the headers, the log's bodies, the pairing frames |
| infrastructure | `relay-crypto`, `relay-memory`, `relay-postgres`, `relay-issuer` | The ports' adapters: Ed25519, SHA-256, RS256 access tokens, randomness and the clocks; the trust logs, enrollments and computers in memory and in Postgres (the migrations of database `code`); the issuer's JWKS over HTTPS |
| interface | `relay-http` | The endpoints and WebSockets |
| bootstrap | `code-server` | The one binary of both contexts (below): configuration, `migrate`, the wiring, errors to Sentry, the one-process lock (`single.rs`) |
| tests | `relay-testkit` (a dev-dependency only), `relay-loadgen`, `server-rules` (`tests/`) | An issuer on fixed keys for tests; the load rig that drives the built binary and measures it (`docs/CAPACITY.md`); the repository's rules |

The session service's context, by the same layers (`docs/SESSION.md`):

| Layer | Crates | What lives there |
| --- | --- | --- |
| core (`no_std`) | `session-domain` | The account, a session and its life, a sign-in's flow, the return path and the outcome a page reads, the profile, ID and logout tokens' claims checked, a ticket's purpose |
| application | `session-application` | Use cases over ports (the store with its lease on one session's refresh token, the issuer, the relay, the clock, randomness, digests, the sealer): sign-in, the tokens held and refreshed one at a time, the page's reads, sign-out and the back-channel |
| protocol | `session-wire` | The page's asks and every answer to it; the issuer's discovery, token, UserInfo and JWT payloads; the relay's ticket and renewal |
| infrastructure | `session-crypto`, `session-memory`, `session-postgres`, `session-upstream` | The clock, randomness, SHA-256 and AES-256-GCM sealing; flows and sessions in memory and in Postgres (schema `session` of database `code`); the issuer over HTTPS (RS256 over its JWKS); the relay is reached in the process |
| interface | `session-http` | `/auth/*`, the two cookies, the same-origin check, `/metrics` |
| bootstrap | `code-server` | The same binary: the two secrets from the environment, the in-process bridge to the relay (`bridge.rs`), which closes an ended session's sockets, `/ready` |

`shared-postgres` (infrastructure, no context) holds what both Postgres adapters run the same way:
the pool, the migration runner under an advisory lock, and the schema check at start. It names no
table and holds no SQL of either context.

The daemon's tests take `relay-http`, `relay-application`, `relay-domain`, `relay-crypto`,
`relay-memory` and `relay-testkit` by path (`localixd/crates/conformance`), so every link test
and the browser suite run against this relay in the process. A change here is a change to what
they test: run them (`localixd/scripts/check`, `bun run test:relay`) before calling it done.

## How a change is made

1. Read `docs/RELAY.md` or `docs/SESSION.md` for what the change touches; a change to the wire
   changes it first (the relay's with the daemon's `docs/link.md`), in the same change.
2. Test first: a domain or application change starts with its test beside the file
   (`x_tests.rs`, wired by `#[path]`), then the code. Ports are tested with in-test fakes.
3. Rules in the core, effects in adapters: time, randomness and ids only through the ports
   (LS-CORE-3). A new crate takes its row in the map first.
4. `scripts/check` before calling it done.

## Rules

"Checked by" names what holds a rule; **review** means nothing does yet.

| Id | Lab id | Rule | Checked by |
| --- | --- | --- | --- |
| R1 | LS-ARCH-1, LS-ARCH-2, LS-ARCH-4 | The crate map above: inward only; a context names no other context's crate. | `tests/repo.rs` `arch_members_are_the_crate_map`, `arch_crates_depend_only_inward`, `arch_contexts_stay_apart` |
| R2 | LS-CORE-1, LS-CORE-3, LS-CORE-6 | Core, application and protocol reach no I/O, runtime, HTTP, database, randomness or crypto crate and name no clock or hash map. | `tests/repo.rs` `arch_pure_crates_reach_no_io_or_crypto_crate`, `arch_pure_sources_name_no_clock_randomness_or_io`; `clippy.toml` |
| R3 | LS-CORE-5 | The core is `no_std`; the pure crates build for `wasm32-unknown-unknown`. | `tests/repo.rs` `arch_core_crates_are_no_std`; `scripts/check` (`wasm`) |
| R4 | LS-ERR-1, LS-ERR-3, LS-ERR-6 | No panic in working code; errors keep their cause; no silent cast. | the clippy deny list in `Cargo.toml` (pedantic, as the daemon's) |
| R5 | LS-ERR-2, LS-TYPE-2, LS-TYPE-3, LS-TYPE-5 | Each crate's errors are its own enums; ids are newtypes parsed at the edge (`Sub`, `DeviceId`, `StreamId`, `Nameplate`); own enums are matched without a `_` arm. | clippy `wildcard_enum_match_arm`, **review** |
| R6 | LS-EVID-2, LS-REPO-3 | Unit tests sit beside their file as `x_tests.rs`. | `tests/repo.rs` `arch_unit_tests_sit_beside_their_file` |
| R7 | LS-DEP-1, LS-DEP-2, LS-DEP-3 | Every dependency is pinned exactly, the version the daemon's workspace pins where both take one, with its reason beside it; `Cargo.lock` is committed; `cargo deny` passes; none unused. | **review**; `deny.toml`; cargo `unused_dependencies` |
| R8 | LS-EVID-6 | The relay is held to `docs/RELAY.md` over HTTP and WebSockets, in the process and as the binary; the session service to `docs/SESSION.md` over HTTP as the binary, against a stand-in issuer and the binary's own relay, each case named after the sentence it proves. | `crates/relay-http/tests/sockets/`, `tests/acceptance/relay/`, `tests/acceptance/session/` (`scripts/acceptance`) |
| R9 | LS-REPO-1, LS-REPO-2 | At most 300 lines of working code a file, 80 a function, cognitive complexity 8. | `tests/repo.rs` `arch_files_are_small`; `clippy.toml` |
| R10 | LS-DOC-3, LS-DOC-7 | Every file opens with `//!`; English only; no outside project an idea came from is named. | `tests/repo.rs` `arch_every_file_says_what_it_is`, `arch_english_only`; **review** |
| R11 | LS-RS-1, LS-GATE-5 | Every crate takes the workspace lints; an exception is `#[expect(…, reason)]` on one item. | `tests/repo.rs` `arch_every_crate_takes_the_workspace_lints`, `arch_workspace_lints_are_at_least_the_template` |
| R12 | LS-SEC-3 | No `unsafe`. | `unsafe_code = "forbid"` |
| R13 | LS-SEC-1 | A token is read only as RS256 with a known `kid`, never a key source of its own; tickets are kept as their digest; the log names no token, ticket, hello or frame, and no guest's address. The session service keeps a cookie only as its SHA-256 and a refresh token only sealed, takes its two secrets from the environment alone, and logs no cookie, token, ticket, code, state or email. An error event to Sentry (`CODE_SENTRY_DSN`) carries no default personal data and no request, and nothing below `error` goes. | **review**; `relay-crypto` and `session-upstream` unit tests; `tests/acceptance/session/` |
| R14 | LS-GATE-1, LS-GATE-4 | The hooks call `scripts/check`, nothing of their own; a person runs the same before a tag. CI checks nothing: it releases (the repository's CONTRIBUTING.md, "Releasing"). | `../lefthook.yml` |
| R15 | LS-CORE-2, LS-EVT-1 | The store ports return boxed futures; nothing blocks on a future but a binary's `main` (the server's, the load rig's); no timer, sleep, interval or periodic task. The tasks are a connection's, a request's under `/auth` (run to its end, `session-http` `detach.rs`) and one per entry posted to the trust log (run to its end with what follows the entry, `relay-http` `log.rs`), each waiting on events alone, a fetch of the issuer's keys (`relay-issuer`, run to its end within the client's deadlines, so a request that hangs up does not end it), and the binary's wait for the end of its one-process lock's connection (`code-server` `single.rs`); a wait for one known moment (a proof's deadline, a socket's next ping, its silence or its token's deadline, a drain) is a `timeout`/`timeout_at` in the task that owns it; a stream's direction keeps one timer armed across its frames instead (`relay-http` `pump_flow.rs`, re-armed only when it fires or a sooner moment comes), since a timer made per frame took the runtime's timer lock per frame (docs/CAPACITY.md, 2026-12-20). | `tests/repo/storage.rs` `arch_store_ports_are_async_and_never_blocked_on`, `arch_no_background_task` (`sleep_until` in `pump_flow.rs` alone); clippy `disallowed-methods` |
| R16 | LS-ARCH-3, LS-REPO-2, LS-GATE-6 | Inside a crate no new dependency closes a cycle between modules, a type has at most 40 methods over all its `impl`s, and no lint is set aside anew. What the code does not meet yet is counted in `tests/repo/structure/baseline.toml`, which only shrinks: mend the code, then write it anew with `cargo test -p server-rules --test repo structure::record -- --ignored`. The files under `tests/repo/structure/` are the lab's, the same in each of its Rust repositories. | `tests/repo/structure.rs` |

## One process

One `code-server` serves a database. What it keeps in memory (the machines' links, the streams,
the pages' tickets, the tokens it holds, the sockets each session opened) is the whole truth only
while no other process serves the same database, so nothing in the code asks another process or
tells one. On Postgres the binary takes a session-level advisory lock at start and holds it while
it serves (`single.rs`): a second process stops before it listens, and the loss of the lock's
connection drains and stops the process. The deployment replaces it with `strategy: Recreate`.
One process on every core of a large machine is the scale this server is built for; its numbers
are in `docs/CAPACITY.md`. A store port stays a trait, so a shared adapter could take its place if
several processes were ever needed, but none is written ahead of that need.

## Migrations

The trust logs and the sessions live in Localix Code's own database, `code`, apart from Localix
ID's. Three roles: the owner (`code_owner`) applies both contexts' migrations with
`code-server migrate` (`CODE_SERVER_DATABASE_OWNER_URL`); the relay's runtime role (`code_app`,
schema `relay`, `RELAY_SERVER_DATABASE_URL`) and the session service's (`code_session`, schema
`session`, `SESSION_SERVER_DATABASE_URL`) read and write their own rows and nothing else, each
through a pool of its own. All three are made with the database, before the first `migrate`. The
files are `crates/<context>-postgres/migrations/NNNN_<slug>.sql`, each set embedded in the binary
and applied under a lock of its own; the session service's table of applied migrations is
`session._sqlx_migrations`, the relay's `public._sqlx_migrations`.

| Id | Lab id | Rule | Checked by |
| --- | --- | --- | --- |
| M1 | LS-EVID-6 | Forward only, numbered from `0001`, each in one transaction with `lock_timeout` and `statement_timeout` set; indexes on live tables built concurrently; constraints added `NOT VALID`, then validated; no database clock; one naming scheme. | `tests/migrations.rs` |
| M2 | LS-EVID-6 | An applied file never changes: each adapter's `migrations.sum` holds each file's SHA-384, and a line committed at `HEAD` never changes or goes. A fix is a new file. | `tests/migrations.rs` `migrations_applied_are_never_edited` |
| M3 | LS-SEC-1 | The runtime role has DML only; serving never migrates; a schema the binary was not built for stops the start. | `relay-postgres` and `session-postgres` `check_schema` (`shared-postgres`); the `store` case of `tests/acceptance/relay/`; every Postgres case of `tests/acceptance/session/` |

## Commands

| Command | What |
| --- | --- |
| `scripts/check --fast` | shellcheck, fmt, clippy (pedantic, `-D warnings`), the repository's rules; seconds on a warm build |
| `scripts/check` | the fast checks, every test, the pure crates' wasm build, `cargo deny`; `--all` adds `scripts/acceptance` |
| `scripts/check --only a,b` | named checks: `shell`, `fmt`, `clippy`, `rules`, `test`, `wasm`, `deny`, `acceptance` |
| `scripts/acceptance` | builds `code-server` and runs `tests/acceptance/relay/` and `tests/acceptance/session/` against it, on the memory store and, with Docker, on Postgres (`postgres:18.7-alpine`, one container for the run); Node 22 or later |
| `cargo run -p code-server -- --config <code-server.toml>` | the relay and the session service in one process (`docs/RELAY.md` and `docs/SESSION.md`, "Configuration"), with `SESSION_SERVER_CLIENT_SECRET` and `SESSION_SERVER_SEAL_KEY` set, and on Postgres `RELAY_SERVER_DATABASE_URL` and `SESSION_SERVER_DATABASE_URL`; `CODE_SENTRY_DSN` optional |
| `target/release/relay-loadgen <links\|storm\|streams\|pages> …` | the load rig against the release binary, one scenario at a time (`docs/CAPACITY.md`, which records its runs) |
| `cargo run -p code-server -- migrate` | both schemas to head, with `CODE_SERVER_DATABASE_OWNER_URL` |
| `docker build server/` from the repository's root | the image (`Dockerfile`, bases pinned by digest), as the local stand builds it |

The image is released with the Web's by a `server-v<version>` tag, the version this workspace's
`Cargo.toml` (`[workspace.package]`) holds: `.github/workflows/server-release.yml` pushes
`ghcr.io/localixai/localix-code-server:<version>` (and `:<commit>`) for linux/amd64, with a build
provenance attestation, once the tag is on main
(the repository's CONTRIBUTING.md, "Releasing"). A version is published once; a fix is the next.

The toolchain is `rust-toolchain.toml`'s, the daemon's. No workflow runs the checks: `scripts/check` is run by hand before a change is called done, and
`scripts/check --all` before a change to a store or to what the docs promise, and before a tag.
