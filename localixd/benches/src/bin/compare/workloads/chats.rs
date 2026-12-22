//! New chats: what a person waits between asking for one and typing into it.

use super::{Runs, Subject, put, put_median};
use crate::client::{initialize, new_session};
use crate::daemon::Daemon;
use crate::home::{Home, Store};
use crate::stats::ms;
use crate::{Failure, Plan};
use std::time::Instant;

/// (8) `session/new`: the first chat after a start, whose harness is started for it, and the
/// `plan.chats` after it, p50.
pub(crate) fn chats(subject: &Subject, plan: &Plan, runs: &mut Runs) -> Result<(), Failure> {
    let home = Home::new(&plan.harness, Store::EMPTY)?;
    let (mut daemon, _) = Daemon::spawn(&subject.command, &home)?;
    initialize(&mut daemon)?;
    let work = home.work();
    let mut made = Vec::with_capacity(plan.chats);
    for _ in 0..=plan.chats {
        let at = Instant::now();
        new_session(&mut daemon, &work)?;
        made.push(ms(at.elapsed()));
    }
    let (first, later) = made
        .split_first()
        .ok_or_else(|| Failure::new("no chat was made"))?;
    put(runs, "new_first_ms", *first);
    put_median(runs, "new_p50_ms", later).map(drop)
}
