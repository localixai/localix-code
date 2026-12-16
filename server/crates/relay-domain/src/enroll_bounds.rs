//! The bounds on an account's enrollment requests (docs/RELAY.md, "Enrollment", Bounds), kept in
//! the store beside the requests: the new requests of the window and the device that made each,
//! the refusals of the window, and the moment a block ends. Judged when a request comes, on the
//! wall clock, so a restart forgets nothing; a request resumed is no new request and counts
//! nothing. A revision is compared and moved by every write, as a request's is.

use crate::enroll::{EnrollRules, later};
use crate::{DeviceId, Timestamp};
use alloc::vec::Vec;

/// One account's bounds.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Bounds {
    /// The new requests of the window: when, and by which device.
    pub asked: Vec<(Timestamp, DeviceId)>,
    /// The refusals of the window.
    pub refused: Vec<Timestamp>,
    /// When the account's block ends, while it is blocked.
    pub blocked_until: Option<Timestamp>,
    /// The write it is at: 0 before the first.
    pub revision: u64,
}

impl Bounds {
    /// Takes a new request of `device` at `now`.
    ///
    /// # Errors
    /// The seconds until a request is taken again, when it is past a bound.
    pub fn admit(
        &mut self,
        rules: &EnrollRules,
        device: &DeviceId,
        now: Timestamp,
    ) -> Result<(), u64> {
        self.forget(rules, now);
        if let Some(until) = self.blocked_until {
            return Err(until.secs().saturating_sub(now.secs()));
        }
        let wait = |times: &mut dyn Iterator<Item = Timestamp>| {
            let oldest = times.min().unwrap_or(now);
            later(oldest, rules.window)
                .secs()
                .saturating_sub(now.secs())
                .max(1)
        };
        if self.asked.len() >= rules.requests_most {
            return Err(wait(&mut self.asked.iter().map(|(at, _)| *at)));
        }
        let mine = self.asked.iter().filter(|(_, by)| by == device);
        if mine.clone().count() >= rules.requests_per_device_most {
            return Err(wait(&mut mine.map(|(at, _)| *at)));
        }
        self.asked.push((now, device.clone()));
        Ok(())
    }

    /// Counts one refusal at `now`; enough of them block the account.
    pub fn refusal(&mut self, rules: &EnrollRules, now: Timestamp) {
        self.forget(rules, now);
        self.refused.push(now);
        if self.refused.len() >= rules.refusals_most {
            self.blocked_until = Some(later(now, rules.block));
            self.refused.clear();
        }
    }

    /// Forgets what is past at `now`.
    fn forget(&mut self, rules: &EnrollRules, now: Timestamp) {
        let within = |at: Timestamp| !later(at, rules.window).has_passed(now);
        self.asked.retain(|(at, _)| within(*at));
        self.refused.retain(|at| within(*at));
        if self
            .blocked_until
            .is_some_and(|until| until.has_passed(now))
        {
            self.blocked_until = None;
        }
    }
}

#[cfg(test)]
#[path = "enroll_bounds_tests.rs"]
mod tests;
