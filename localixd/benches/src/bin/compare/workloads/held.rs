//! Sessions of a long history opened and held: how long a chat takes to open from its harness and
//! again from the daemon, a page of it read on the way up, and what the daemon takes at rest,
//! before any of it and with all of them held.

use super::{Runs, Subject, put, put_median};
use crate::client::{close, initialize, older, open_page, open_tail, walk};
use crate::daemon::Daemon;
use crate::home::{Home, Store};
use crate::stats::{mib, millis, ms, quantile_of};
use crate::{Failure, Plan};
use std::time::Instant;

/// The pages of one session's history a person scrolls up through.
const SCROLLED: usize = 10;

/// (1), (4), (7): memory and CPU at rest after the start, then `plan.held` sessions of a
/// `plan.history_bytes` history each opened from their tail and held, the time of each opening,
/// of each opened again as a person who comes back to it does, of each older page of one, and
/// memory and CPU at rest with them held.
pub(crate) fn held(subject: &Subject, plan: &Plan, runs: &mut Runs) -> Result<(), Failure> {
    let store = Store {
        sessions: plan.held,
        held: plan.held,
        history_bytes: plan.history_bytes,
    };
    let home = Home::new(&plan.harness, store)?;
    let (mut daemon, _) = Daemon::spawn(&subject.command, &home)?;
    initialize(&mut daemon)?;
    at_rest(
        &mut daemon,
        plan,
        runs,
        ["idle_rss_mb", "idle_cpu_ms", "idle_messages"],
    )?;
    let ids = walk(&mut daemon)?;
    if ids.len() != usize::try_from(plan.held).unwrap_or(usize::MAX) {
        let listed = ids.len();
        return Err(Failure::new(format!(
            "{listed} sessions listed of {}",
            plan.held
        )));
    }
    let work = home.work();
    let mut opens = Vec::with_capacity(ids.len());
    for id in &ids {
        let at = Instant::now();
        open_tail(&mut daemon, id, &work)?;
        opens.push(ms(at.elapsed()));
    }
    let p50 = put_median(runs, "tail_open_p50_ms", &opens)?;
    let most = quantile_of(&opens, 1000).unwrap_or(p50);
    put(runs, "tail_open_max_ms", most);
    let mut again = Vec::with_capacity(ids.len());
    let mut mark = None;
    for id in &ids {
        close(&mut daemon, id)?;
        let at = Instant::now();
        let page = open_page(&mut daemon, id, &work, None)?;
        again.push(ms(at.elapsed()));
        mark = page["older"].as_str().map(|mark| (id, mark.to_owned()));
    }
    put_median(runs, "page_open_p50_ms", &again)?;
    let mut pages = Vec::with_capacity(SCROLLED);
    while let Some((id, before)) = mark.take().filter(|_| pages.len() < SCROLLED) {
        let at = Instant::now();
        mark = older(&mut daemon, id, &before)?.map(|next| (id, next));
        pages.push(ms(at.elapsed()));
    }
    put_median(runs, "history_page_p50_ms", &pages)?;
    at_rest(
        &mut daemon,
        plan,
        runs,
        ["held_rss_mb", "held_cpu_ms", "held_messages"],
    )
}

/// Lets the daemon settle, then measures `plan.idle` of rest: resident memory at its end, CPU
/// time spent in it, and the messages it sent meanwhile, under `names`.
fn at_rest(
    daemon: &mut Daemon,
    plan: &Plan,
    runs: &mut Runs,
    [rss, cpu, said]: [&'static str; 3],
) -> Result<(), Failure> {
    daemon.quiet(plan.settle)?;
    let before = daemon.sample()?;
    let heard = daemon.quiet(plan.idle)?;
    let after = daemon.sample()?;
    put(runs, rss, mib(after.rss_kb));
    let spent = after.cpu_ms.saturating_sub(before.cpu_ms);
    put(runs, cpu, millis(spent));
    if !heard.is_empty() {
        crate::say(&format!("{said}: heard {heard:?}"));
    }
    let count = u64::try_from(heard.len()).unwrap_or(u64::MAX);
    put(runs, said, millis(count));
    Ok(())
}
