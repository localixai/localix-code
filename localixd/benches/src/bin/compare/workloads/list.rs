//! The list of many sessions the daemon made: how long a daemon that knows them takes to show the
//! first page after its start, and the whole list.

use super::{Runs, Subject, put, put_median};
use crate::client::{initialize, walk};
use crate::daemon::Daemon;
use crate::home::{Home, Store};
use crate::stats::ms;
use crate::{Failure, Plan};
use serde_json::json;
use std::time::Instant;

/// (5) `session/list` of `plan.listed` sessions the daemon's store has: from its start to the
/// first page a client is answered, then every page of the list, `plan.walks` times: the p50 of
/// a whole walk.
pub(crate) fn list(subject: &Subject, plan: &Plan, runs: &mut Runs) -> Result<(), Failure> {
    let store = Store {
        sessions: plan.listed,
        ..Store::EMPTY
    };
    let home = Home::new(&plan.harness, store)?;
    let (mut daemon, started) = Daemon::spawn(&subject.command, &home)?;
    initialize(&mut daemon)?;
    daemon.request("session/list", &json!({}))?;
    put(runs, "list_first_page_ms", ms(started.elapsed()));
    let mut walks = Vec::with_capacity(plan.walks);
    for _ in 0..plan.walks {
        let at = Instant::now();
        let ids = walk(&mut daemon)?;
        walks.push(ms(at.elapsed()));
        if ids.len() != usize::try_from(plan.listed).unwrap_or(usize::MAX) {
            let listed = ids.len();
            return Err(Failure::new(format!(
                "{listed} sessions listed of {}",
                plan.listed
            )));
        }
    }
    put_median(runs, "list_all_p50_ms", &walks).map(drop)
}
