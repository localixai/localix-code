//! `links` and `storm`. `links N`: N machines hold their links; the server's memory before and
//! after, per link, and how long a link takes to be placed. `storm N`: then every link drops at
//! once and every machine dials again at once, as after a network blip: how long until all are
//! placed again and how many dials failed (a full accept queue, a refused upgrade).

use crate::clock::{mark, percentile, ratio, wait};
use crate::fleet;
use crate::machine::{Machine, Rig};
use crate::server::Server;
use crate::socket::Failed;
use std::sync::Arc;
use std::time::Duration;

/// `links`: the report's lines.
pub(crate) async fn links(
    rig: &Arc<Rig>,
    server: &Server,
    machines: &[Arc<Machine>],
    ramp: usize,
) -> Result<Vec<String>, Failed> {
    let idle = server.rss_kib().await?;
    let started = mark();
    let mut fleet = fleet::start(rig, machines, ramp);
    let (mut times, failed) = fleet.placed(machines.len()).await;
    let took = started.elapsed();
    // Let the last sockets settle into their steady buffers before memory is read.
    wait(Duration::from_secs(2)).await;
    let held = server.rss_kib().await?;
    let n = u64::try_from(times.len()).unwrap_or(u64::MAX);
    Ok(vec![
        format!(
            "links: {} placed in {:.1} s, {failed}",
            times.len(),
            took.as_secs_f64()
        ),
        format!(
            "place: p50 {:?} p99 {:?}",
            percentile(&mut times, 500),
            percentile(&mut times, 990)
        ),
        format!(
            "memory: idle {} MiB, held {} MiB, {:.1} KiB per link",
            idle / 1024,
            held / 1024,
            ratio(held.saturating_sub(idle), n)
        ),
    ])
}

/// `storm`: the report's lines.
pub(crate) async fn storm(
    rig: &Arc<Rig>,
    machines: &[Arc<Machine>],
    ramp: usize,
) -> Result<Vec<String>, Failed> {
    let mut fleet = fleet::start(rig, machines, ramp);
    let (up, _failed) = fleet.placed(machines.len()).await;
    if up.len() < machines.len() {
        return Err(format!("only {} of {} links came up", up.len(), machines.len()).into());
    }
    let started = mark();
    fleet.drop_all();
    let (mut times, failed) = fleet.placed(machines.len()).await;
    let took = started.elapsed();
    Ok(vec![
        format!(
            "storm: {} links back in {:.2} s, {failed}",
            times.len(),
            took.as_secs_f64()
        ),
        format!(
            "place: p50 {:?} p99 {:?} max {:?}",
            percentile(&mut times, 500),
            percentile(&mut times, 990),
            percentile(&mut times, 1000)
        ),
    ])
}
