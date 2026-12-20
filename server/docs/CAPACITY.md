# What one `code-server` carries

One process serves a database (AGENTS.md, "One process"), so its numbers are the service's. They
come from the load rig, `relay-loadgen` (`crates/relay-loadgen`), which runs the built binary
against an issuer of its own on the memory store and drives it over real sockets as machines,
clients and pages do. A number quoted elsewhere comes from a run recorded here.

## Running it

```sh
cargo build --release -p code-server -p relay-loadgen
ulimit -n 65536
target/release/relay-loadgen links   --n 15000 --concurrency 100
target/release/relay-loadgen storm   --n 10000 --concurrency 100
target/release/relay-loadgen streams --n 1000 --size 100   --window 1 --secs 10
target/release/relay-loadgen streams --n 64   --size 16384 --window 8 --secs 10
target/release/relay-loadgen streams --n 64   --size 65536 --window 4 --secs 10
target/release/relay-loadgen pages   --n 16   --concurrency 8 --secs 1
```

One scenario at a time, on a machine doing nothing else, with half a minute between runs: the
rig's closed connections wait out TCP's `TIME_WAIT` (30 s on macOS) holding their ports.

- `links N`: N machines hold their links (16 to an account, admission by the account). The
  server's resident memory idle and with them held, per link, and how long a link takes from its
  dial to being placed (the hello answered with the log's tip).
- `storm N`: then every link is cut at once (a reset, as a network that went away) and every
  machine dials again at once: how long until all are placed again.
- `streams N`: a client's stream to each of N machines; each sends frames of `--size` bytes with
  at most `--window` in flight, the machine echoes them. A frame carries when it was sent, so an
  echo is a round trip through the relay twice. `--window 1` is the relay's cost at rest; a
  larger window its throughput and the latency under it. The server's CPU time over the run says
  how many cores it kept busy.
- `pages`: pages opening sockets as the Web's does: a ticket (`POST /v1/ticket`), the socket by
  it, the proof, one frame echoed through the machine, the close.

## Limits of the rig, not of the server

- Everything is on loopback, the rig and the server on the same cores: a throughput figure is
  for both together, and a latency includes the rig's own scheduling.
- One client address to one server port has about 16 000 ephemeral ports (49152 to 65535), so a
  run holds at most that many sockets, and churn (`pages`) runs out of ports in about a second:
  a `pages` run longer than that measures the ports, not the server. The memory per link is what
  scales to more.
- The system caps the listen backlog the server asks (511) at its own `somaxconn`: 128 on macOS,
  4096 on current Linux. Past it a SYN is dropped and the client waits out retransmits (about
  18 s on macOS), so the rig dials at most `--concurrency` at once, below the cap.

## Baseline, 2026-12-19

Apple M5, 10 cores, 24 GiB; macOS 26; the tree of TERM-153 (one process, before the stream pump
of TERM-154's S3). Release build.

| Run | Result |
| --- | --- |
| `links 15000` | placed in 1.2 s, none failed; a link placed in p50 6.2 ms, p99 24 ms (100 dialling at once); **9 MiB idle, 1574 MiB held: 107 KiB per link** (146 KiB at 6000) |
| `storm 10000` | all back in 1.0 s, none failed; p50 8.6 ms, p99 53 ms |
| `streams 1000 x 100 B, window 1` | 75 000 round trips/s; p50 13.2 ms, p99 44.6 ms, p99.9 68.6 ms; 4.3 cores busy |
| `streams 64 x 16 KiB, window 8` | 1418 MiB/s each way; p50 5.4 ms, p99 7.4 ms; 3.6 cores, 395 MiB/s per core |
| `streams 64 x 64 KiB, window 4` | 2506 MiB/s each way; p50 6.3 ms, p99 8.5 ms; 3.2 cores, 777 MiB/s per core |
| `pages 16, 8 at once` | about 2700 sockets/s until the rig's ports ran out; an open (ticket, socket, proof, one echo) p50 1.2 ms, p99 1.8 ms |

What it says:

- **Memory per idle link is the cost that limits one process**: 107 to 146 KiB, almost all of it
  the WebSocket's read buffer, which the library allocates at 128 KiB for every socket whatever
  it carries. 50 000 machines would hold 5 to 7 GiB. A link carries a few small text frames; a
  buffer of 4 KiB there brings it to tens of KiB (TERM-154, S3).
- **Small frames cost CPU per frame**: at 100 bytes the relay moves 300 000 frames a second
  (each round trip is four of its hops) on 4.3 cores, about 14 µs a frame, against 64 KiB frames
  at 777 MiB/s a core. Each frame arms a timer, subscribes and wakes four loops and flushes on its
  own (`relay-http/src/pump.rs`, `pump_io.rs`); S3 takes those out of the per-frame path.
- A reconnect storm of 10 000 machines is over in a second, and a restart's spread
  (`restart_spread`, 10 s) keeps a real one far below that.

## After the read buffer and the stream pump, 2026-12-20

The same machine and runs, after TERM-154's S3: every socket starts with a 4 KiB read buffer that
grows to the frames it carries (`relay-http/src/upgrade.rs`), and a stream's directions read one
end and write the other's socket straight, with no queue between them, one timer armed per
direction across its frames and one wait for the stop, the phase and the fate kept across them,
frames fed in batches with one flush (`pump.rs`, `pump_io.rs`, `pump_flow.rs`).

| Run | Before | After |
| --- | --- | --- |
| `links 15000`, memory per link | 107 KiB (1574 MiB held) | **21 KiB** (317 MiB held) |
| `streams 1000 x 100 B, window 1` | 75 000 round trips/s on 4.3 cores; p99 44.6 ms, p99.9 68.6 ms | **91 500/s on 3.0 cores**; p99 16.7 ms, p99.9 25.8 ms |
| `streams 64 x 16 KiB, window 8` | 1418 MiB/s, 395 MiB/s a core; p50 5.4 ms | **1908 MiB/s, 562 MiB/s a core**; p50 3.7 ms |
| `streams 64 x 64 KiB, window 4` | 2506 MiB/s, 777 MiB/s a core | 2658 to 2723 MiB/s, 663 to 692 MiB/s a core |

What changed the most, by a profile of the server under the 100-byte run (`sample`): waits on a
lock went from 10 585 samples to 425. Each frame used to make a timer for its end's liveness and
another for its token's deadline, and to register three waits anew; each of those took a lock
the whole runtime shares. The server's time is now the sockets' own sends and receives.

50 000 idle machines now hold about 1 GiB. The 64 KiB run is within the noise of a rig that
shares the cores with the server; its tail (p99.9 between 45 and 101 ms across runs) is the
rig's scheduling, by the same profile.
