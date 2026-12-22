//! The workloads, each one run of one daemon from its start in a fresh folder: what it measures
//! goes into [`Runs`] under the metric's name, one value a run.

pub(crate) mod chats;
pub(crate) mod flow;
pub(crate) mod held;
pub(crate) mod list;

use crate::client::{initialize, new_session, turn};
use crate::daemon::Daemon;
use crate::home::{Home, Store};
use crate::stats::{ms, quantile_of};
use crate::{Failure, Plan};
use std::collections::BTreeMap;
use std::ffi::OsString;
use std::time::Instant;

/// The daemon's values: per metric, one a run.
pub(crate) type Runs = BTreeMap<&'static str, Vec<f64>>;

/// The daemon to measure: its name and the command that starts it.
#[derive(Debug, Clone)]
pub(crate) struct Subject {
    /// `localixd`.
    pub(crate) name: &'static str,
    /// The program and the arguments before `acp`.
    pub(crate) command: Vec<OsString>,
}

/// Adds one run's `value` of `metric`.
fn put(runs: &mut Runs, metric: &'static str, value: f64) {
    runs.entry(metric).or_default().push(value);
}

/// Adds the p50 of one run's `values` as `metric`.
fn put_median(runs: &mut Runs, metric: &'static str, values: &[f64]) -> Result<f64, Failure> {
    let p50 = quantile_of(values, 500)
        .ok_or_else(|| Failure::new(format!("{metric}: nothing was measured")))?;
    put(runs, metric, p50);
    Ok(p50)
}

/// (2) From spawn to the answer of `initialize`: cold, the first start in a fresh folder (no
/// store yet), and warm, a later start in a folder a start already made.
pub(crate) fn start(subject: &Subject, plan: &Plan, runs: &mut Runs) -> Result<(), Failure> {
    let cold = Home::new(&plan.harness, Store::EMPTY)?;
    let (mut daemon, spawned) = Daemon::spawn(&subject.command, &cold)?;
    initialize(&mut daemon)?;
    put(runs, "start_cold_ms", ms(spawned.elapsed()));
    drop(daemon);
    for _ in 0..plan.warm_starts {
        let (mut daemon, spawned) = Daemon::spawn(&subject.command, &cold)?;
        initialize(&mut daemon)?;
        put(runs, "start_warm_ms", ms(spawned.elapsed()));
    }
    Ok(())
}

/// (3) One prompt's round trip through the fake harness (`say ping`: one message, then idle),
/// after `plan.warm_turns` turns, over `plan.rounds` turns: its p50 and p99.
pub(crate) fn prompt(subject: &Subject, plan: &Plan, runs: &mut Runs) -> Result<(), Failure> {
    let home = Home::new(&plan.harness, Store::EMPTY)?;
    let (mut daemon, _) = Daemon::spawn(&subject.command, &home)?;
    initialize(&mut daemon)?;
    let session = new_session(&mut daemon, &home.work())?;
    for _ in 0..plan.warm_turns {
        turn(&mut daemon, &session, "say warm")?;
    }
    let mut trips = Vec::with_capacity(plan.rounds);
    for _ in 0..plan.rounds {
        let at = Instant::now();
        turn(&mut daemon, &session, "say ping")?;
        trips.push(ms(at.elapsed()));
    }
    let p50 = put_median(runs, "prompt_p50_ms", &trips)?;
    put(
        runs,
        "prompt_p99_ms",
        quantile_of(&trips, 990).unwrap_or(p50),
    );
    Ok(())
}
