# A stalled client beside a fast one, before any change (2026-12-12)

What a client that stops reading costs the others and the daemon (S6, P2, D6). Taken on the
working tree over `b3db5bb2` with the session-index change of the same day, on one Mac,
by `cargo test -p localixd --test slow_client -- --nocapture` (debug build, one
current-thread runtime, tokio's paused clock).

## Setup

The real shell and adapters (`Adapters`, the SQLite store in memory) and clients on in-memory
transports (`tokio::io::duplex`, 64 KiB each way, like a local socket's buffer). A fast client
fills 8 settings keys of 2 KiB each, then changes one 1,000 times, one after another; each change
is told to every client as `_ai.localix/prefs/changed` with the whole map (about 16.5 KiB a
line). Then it lists (`session/list`), cancels a session it does not have and reads the settings.
`stalled` clients stop reading after `initialize`. A client named `gone` does not read either
until it is revoked, so every row has at least one client that is not reading. Then `gone` and
the first stalled client are revoked (`Input::Grants` without them), and the rest read
everything.

## Result

| Stalled | Change p50 | p99 | max | List | Cancel + get | Bytes owed to each stalled | Changes a stalled client got later | Sent to a revoked stalled client |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 1.00 ms | 1.23 ms | 1.28 ms | 2.1 ms | 0.56 ms | 16.6 MB | 1,008 of 1,008 | - |
| 1 | 1.01 ms | 1.25 ms | 2.23 ms | 2.0 ms | 0.51 ms | 16.6 MB | 1,008 of 1,008 | 1,008 |
| 2 | 1.03 ms | 1.25 ms | 2.74 ms | 3.6 ms | 0.54 ms | 16.6 MB | 1,008 of 1,008 | 1,008 |
| 8 | 1.13 ms | 1.39 ms | 1.89 ms | 6.0 ms | 0.52 ms | 16.6 MB | 1,008 of 1,008 | 1,008 |

A first run with 200 changes of 15 KiB values (about 120 KiB a line) gave the same picture:
change p50 6.2 to 6.4 ms with 0 to 8 stalled, and 25.1 MB owed to each stalled client.

## What it says

- The fast client is not held. Its waits stay flat from 0 to 8 stalled clients. The shell never
  waits on a stalled client's outbox (`OUTBOX` 256), because that outbox never fills: the
  connection's task hands each frame to the ACP SDK at once, and the SDK keeps what it has not
  written in an unbounded queue (`agent-client-protocol` at `4656755`, `jsonrpc.rs`,
  `mpsc::unbounded` for outgoing messages). 1,008 frames went past a bound of 256 with no wait.
- The memory is not bounded. Everything a stalled client is told stays in that queue: about
  16.6 MB for each such client in this run, growing with the traffic, with no limit (S6, P2 hold
  for our channels and not for the SDK's).
- Nothing is lost: once it reads again, a stalled client gets every change in order.
- A revoked client is sent its backlog before the close. The core closes it (`Effect::CloseClient`)
  and the outbox's `Close` follows the queued frames. The SDK then writes its queue before the
  transport closes: the listener's `4403` (`served/outgoing.rs`, `poll_close`) and the link
  stream's (`link/sealed.rs`) come after it. A revoked client that never reads again keeps its
  queue in memory for as long as its transport stays open.

The timing figures are from a debug build. They compare rows with each other, and none of them
is a budget.

## After the change (same day)

The change: at most `BACKLOG` (32) messages wait in the SDK's queue for each client
(`crates/acp/src/credit.rs`). When a client's outbox (256) is full, the shell waits at most
`SLOW_CLIENT` (250 ms) and then cuts that client (`client.too_slow`). A revocation cuts the
connection at once and drops whatever waited for it. A cut transport gets `CLOSE_WITHIN` (1 s) to
close and is then let go.

The test changed with it (`a_stalled_client_is_cut_and_holds_no_one`). The keys are filled first,
so every line is the same size (16.5 KiB). 100 changes come before the revocation and 900 after.
`gone` and the stalled `victim` are revoked between the two parts. The test moves the paused clock
while it waits, so each 250 ms wait costs a few milliseconds of wall time.

| Stalled | Change p50 | p99 | max | List | Cancel + get | Sent to the revoked stalled client | Changes a stalled client got before its cut |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 1.01 ms | 2.03 ms | 4.0 ms | 1.5 ms | 0.56 ms | 4 of 100 | - |
| 1 | 1.00 ms | 1.24 ms | 18.4 ms | 1.2 ms | 0.52 ms | 4 of 100 | 4 of 1,000 |
| 2 | 1.01 ms | 1.30 ms | 35.6 ms | 1.8 ms | 0.52 ms | 4 of 100 | 4 of 1,000 |
| 8 | 1.01 ms | 1.27 ms | 144.2 ms | 2.5 ms | 0.56 ms | 4 of 100 | 4 of 1,000 |

- The memory is bounded: a stalled client holds at most its outbox and 32 messages, about 4.6 MB
  at this line size, and only until its cut. Before the change it held 16.6 MB, and that grew
  with traffic.
- A revoked client gets only what its transport took before the revocation: 4 lines, a 64 KiB
  pipe's worth. Before the change it got everything that waited (1,008 in the run above).
- The fast client's p50 and p99 do not move. Its max grows with the stalled clients, because
  each one costs one `SLOW_CLIENT` wait before its cut, one after another within one broadcast.
  In real time that is 250 ms for each stalled client, once: 2 s for 8 clients that stall
  together. The max column above is not real time, because the test moves the paused clock.
