# Session index on reconnect, 2026-12-12

Core microbenchmark, Darwin arm64, Rust 1.100.0. Both builds use the same
[benchmark](../../crates/core/benches/index.rs) and Cargo.lock. A is the source tree
of `b3db5bb23f04309b62df2d079c396f44f5d55b08` with that benchmark copied in.
B includes the changes to `index/changes.rs` and `index/tell.rs`. Both release
binaries were built before timing. Runs were sequential, A1 → B1 → B2 → A2,
with no concurrent build or test run from this experiment.

The table reports each run's median from the local budget gate in nanoseconds.
The last column compares the mean of the two B medians with the mean of the
two A medians. Negative values mean less elapsed time. Two runs per build on
one machine provide a local comparison only.

| Core request | A1 ns | B1 ns | B2 ns | A2 ns | Change |
| --- | ---: | ---: | ---: | ---: | ---: |
| sessions/since current | 820 | 521 | 536 | 857 | -37.0% |
| sessions/since one change | 1,808 | 1,468 | 1,473 | 1,795 | -18.4% |
| sessions/since 1000 distinct changes | 1,880,841 | 1,015,162 | 1,002,156 | 1,876,945 | -46.3% |
| session/list of 10,000, cwd filtered (one page) | 378,404 | 377,137 | 377,869 | 372,317 | +0.6% |
| a whole read of 10,000, 1,000 of them changed and told | 17,589,687 | 17,460,750 | 17,123,475 | 17,657,138 | -1.9% |

The fixture populates 10,000 sessions. Replay starts at the current cursor,
one change behind or at the boundary of the 1,000 retained changes. It includes
the access decision and building the JSON value returned by the core. The fixture
checks the count and absence of a reset before timing. The page and full reread
measure separate workloads on the same index. This run excludes transport,
client rendering, agent startup, database I/O and network latency.

To repeat, use a unique label per invocation in each tree.

```sh
cargo bench --locked -p localixd-core --bench index -- --warm-up-time 1 --measurement-time 2 --sample-size 20 --noplot --save-baseline before1
```
