//! The last day of a device's access coming to its end (`expires` in `access.toml`): the grants
//! are read again at that one known moment (E5), so the core closes the device's connections as
//! for a revoke (S1). One timer is armed, for the earliest day still to end, again after each
//! reading of access's files. Files the system could not read, then, as they changed or as they were
//! first followed, are read again at a moment that doubles while it still fails, from [`AGAIN`] to
//! [`MOST_AGAIN`], as a failed watch is opened again: no change of theirs would tell what they say.

use std::time::Duration;

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::time::{Date, Timestamp};
use localixd_core::Input;
use tokio::time::Instant;

use super::access::{AccessFollow, Unread};
use super::{Follower, Task};

/// A day in milliseconds.
const DAY: u64 = 86_400_000;
/// Files that could not be read are read again after this, doubled each time it fails.
const AGAIN: Duration = Duration::from_secs(1);
/// The longest wait before they are read again.
const MOST_AGAIN: Duration = Duration::from_secs(60);

/// The earliest last day of a device let in now.
#[derive(Debug)]
pub(super) struct Ends {
    /// When the day is over in UTC, in milliseconds after the Unix epoch.
    over: u64,
    /// The same moment on the timer's clock, which stands while the computer sleeps: it may come
    /// late then, never early for long, as the wall clock is asked once it comes.
    pub(super) at: Instant,
    /// How long the files were waited for last, once they could not be read.
    waited: Option<Duration>,
}

impl Ends {
    /// The end of `day`, seen from `now` on the wall clock; none for a day before the epoch.
    pub(super) fn of(day: &Date, now: u64) -> Option<Self> {
        let start = Timestamp::try_from(format!("{}T00:00:00.000Z", day.as_str())).ok()?;
        Some(Self::seen(start.unix_millis()?.saturating_add(DAY), now))
    }

    fn seen(over: u64, now: u64) -> Self {
        let left = Duration::from_millis(over.saturating_sub(now));
        Self {
            over,
            at: Instant::now() + left,
            waited: None,
        }
    }

    /// Files that could not be read now, though they changed or are first followed: read again as
    /// at the end of a day, whatever days they name.
    fn unread() -> Self {
        let read_now = Self {
            over: 0,
            at: Instant::now(),
            waited: None,
        };
        read_now.again()
    }

    /// The same end, its files to be read again after a wait longer than the last.
    fn again(&self) -> Self {
        let wait = (self.waited).map_or(AGAIN, |waited| (waited * 2).min(MOST_AGAIN));
        Self {
            over: self.over,
            at: Instant::now() + wait,
            waited: Some(wait),
        }
    }
}

/// Resolves as the day is over; pending while no device has a last day.
pub(super) async fn over(ends: Option<&Ends>) {
    match ends {
        Some(ends) => tokio::time::sleep_until(ends.at).await,
        None => std::future::pending().await,
    }
}

impl Task {
    /// Access's files as `follow` reads them now, their next last day waited for: every device's
    /// grant, or none when they do not read, said in the log. Those the system could not read are
    /// told by the timer once it can; one that does not parse is read as it is corrected.
    pub(super) async fn access_read(&mut self, follow: &AccessFollow) -> Option<Vec<DeviceGrant>> {
        match follow.try_read().await {
            Ok(read) => {
                self.ends = read.ends;
                Some(read.grants)
            }
            Err(unread) => {
                follow.say(&unread);
                if matches!(unread, Unread::Failed(_)) {
                    self.ends = Some(Ends::unread());
                }
                None
            }
        }
    }

    /// The timer came: the grants as they are now are told, the next last day waited for. A wall
    /// clock not there yet (set back meanwhile) is waited for again.
    pub(super) async fn day_over(&mut self) {
        let Some(ends) = self.ends.take() else { return };
        let follow = self.followers.values().find_map(|each| match each {
            Follower::Access(follow) => Some(follow.clone()),
            Follower::Install(_) | Follower::Binary => None,
        });
        let Some(follow) = follow else { return };
        let now = (follow.wall)();
        if now < ends.over {
            self.ends = Some(Ends::seen(ends.over, now));
            return;
        }
        match follow.try_read().await {
            Ok(read) => {
                self.ends = read.ends;
                self.pending.push_back(Input::Grants(read.grants));
            }
            Err(unread) => {
                // Said once, never at an attempt that fails again.
                if ends.waited.is_none() {
                    follow.say(&unread);
                }
                // One that does not parse is read as it is corrected: that is a change.
                self.ends = matches!(unread, Unread::Failed(_)).then(|| ends.again());
            }
        }
    }
}
