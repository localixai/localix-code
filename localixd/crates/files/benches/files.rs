//! The files' hot calls, with budgets (V7, test-criterion-bench): a call slower than its budget
//! fails `cargo bench -p localixd-files` (the gate is `localixd-bench`'s). All in memory: what
//! is measured is this crate's work, which runs on the shell's one task, so every budget is what
//! that task may spend before the next client's message waits.
//!
//! - A burst of 10 000 watch events folded and said: a checkout or an install writes that many
//!   files at once, and the shell must fold them without holding everyone else past a frame of the
//!   web (16 ms); the budget is 10 ms, 1 µs an event.
//! - One keystroke of a search ranked over 200 000 paths (`SEARCH_FILES`, the most a listing
//!   holds): a person typing sees each answer within 100 ms, so ranking gets 60 ms.
//!
//! Measured on the machine that set them (an Apple silicon laptop, 2026-11-28, `cargo bench`):
//! the figures beside each budget below.

use std::hint::black_box;
use std::path::PathBuf;
use std::process::ExitCode;
use std::time::Duration;

use localixd_bench::Bench;
use localixd_contracts::ext::files::SEARCH_FILES;
use localixd_contracts::time::Now;
use localixd_files::rank::rank;
use localixd_files::watch::{Effect, Watches};

/// Measured: 0.75 ms (median).
const BURST: Duration = Duration::from_millis(10);
/// Measured: 24.4 ms (median).
const RANK: Duration = Duration::from_millis(60);

const EVENTS: usize = 10_000;

fn burst(paths: &[PathBuf]) -> usize {
    let mut watches: Watches<u32> = Watches::new(48);
    let mut effects = Vec::with_capacity(4);
    watches.watch("/work/repo", 1, &mut effects);
    let Some(Effect::Open { id, .. }) = effects.pop() else {
        return 0;
    };
    watches.opened(id, &mut effects);
    let now = Now::from_millis(5);
    for path in paths {
        watches.seen(now, id, Some(path));
    }
    let due = watches.next_due().unwrap_or(now);
    watches.on_due(due, &mut effects);
    effects.len()
}

/// A session file of JSON lines of the sizes a harness writes: most short, some long.
fn main() -> ExitCode {
    let mut bench = Bench::from_args();
    let paths: Vec<PathBuf> = (0..EVENTS)
        .map(|i| PathBuf::from(format!("/work/repo/src/mod{}/file{i}.rs", i % 50)))
        .collect();
    bench.measure(
        "watch: a burst of 10 000 events folded and said",
        BURST,
        || {
            black_box(burst(black_box(&paths)));
        },
    );
    let files: Vec<String> = (0..SEARCH_FILES)
        .map(|i| format!("pkg{}/mod{}/file{i}.rs", i % 50, i % 997))
        .collect();
    bench.measure("rank: one keystroke over 200 000 paths", RANK, || {
        black_box(rank(black_box(&files), "mod99/file", 50));
    });
    bench.finish()
}
