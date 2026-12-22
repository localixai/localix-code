//! The prepared system in one run's hands at a time: while a run makes, checks or copies it, the
//! runs of other servers wait. A wait ends as the system is let go, or as the server of the run
//! that waits is stopped or removed: each of these wakes it.

use std::collections::HashMap;
use std::sync::PoisonError;

use super::{Fleet, Live, Run};

/// The prepared system in one run's hands, until this is dropped.
#[derive(Debug)]
pub struct Hold<'a> {
    fleet: &'a Fleet,
    id: String,
}

impl Fleet {
    /// The prepared system for `run` alone; `waits` is told once when another server's run has it.
    /// None when `run` was asked to end before it had it.
    pub fn hold(&self, run: &Run, waits: impl FnOnce()) -> Option<Hold<'_>> {
        let halted = |live: &HashMap<String, Live>| {
            live.get(&run.id).is_none_or(|server| server.halted(run))
        };
        let wait = |live: &mut HashMap<String, Live>| {
            !halted(live) && live.values().any(|server| server.holds)
        };
        let taken = wait(&mut self.lock());
        if taken {
            waits();
        }
        let mut live = self
            .changed
            .wait_while(self.lock(), wait)
            .unwrap_or_else(PoisonError::into_inner);
        if halted(&live) {
            return None;
        }
        live.get_mut(&run.id)?.holds = true;
        Some(Hold {
            fleet: self,
            id: run.id.clone(),
        })
    }
}

impl Drop for Hold<'_> {
    fn drop(&mut self) {
        self.fleet.change(&self.id, |live| live.holds = false);
    }
}

#[cfg(test)]
#[path = "system_tests.rs"]
mod tests;
