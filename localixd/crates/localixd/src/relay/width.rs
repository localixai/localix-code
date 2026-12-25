//! How far ahead another machine may answer the client this one carries (`pipe`): a page that reads
//! a film there by slices keeps a long link busy only while as much is on its way as the link holds
//! in a round trip, and the 256 KiB a channel starts with fill 44 % of 20 Mbit/s at 150 ms. A
//! wide window is a long queue for everything else that is answered, so it follows what the link
//! carries: the best rate of the last samples times the round trip and a slack, never under what every
//! channel has nor over [`MOST`], and back to the first once nothing came for a while. A link of
//! 5 Mbit/s keeps the first.
//!
//! The round trip is asked by a `PING` beside a line of the client's after a quiet time, so that no
//! queue of ours is in it. While bytes flow without a pause it stands as it was measured.

use std::time::Duration;

/// What a channel starts with (`docs/channels.md`, "Credit").
const FIRST: u64 = 262_144;
/// The most the other machine is let ahead.
const MOST: u64 = 1_048_576;
/// Credit goes back a quarter of the first window at a time: so much is always late.
const LATE: u64 = FIRST / 4;
/// The smallest change worth its frame.
const STEP: u64 = 16_384;
/// What stands in the link's queue beside a round trip's bytes: a third of the trip, at least this.
const SLACK: Duration = Duration::from_millis(60);
/// The shortest sample of the rate.
const SAMPLE: Duration = Duration::from_millis(50);
const SAMPLES: usize = 4;
/// Nothing came for so long: what was read is over.
const QUIET: Duration = Duration::from_secs(1);

/// A change to the channel's window.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Change {
    /// The other machine may send so much more.
    Wider(u32),
    /// And so much less again.
    Narrower(u32),
}

/// The window of the `acp` channel to the other machine, each moment told as the time since it began.
#[derive(Debug)]
pub(crate) struct Width {
    window: u64,
    trip: Option<Duration>,
    asked: Option<Duration>,
    /// When bytes last came.
    last: Option<Duration>,
    /// The sample under way: since when, and how much came of it.
    since: Option<Duration>,
    got: u64,
    /// Bytes a second, the newest last.
    rates: Vec<u64>,
}

impl Width {
    pub(crate) fn new() -> Self {
        Self {
            window: FIRST,
            trip: None,
            asked: None,
            last: None,
            since: None,
            got: 0,
            rates: Vec::with_capacity(SAMPLES),
        }
    }

    /// The client says something at `now`: whether the round trip is to be asked with it, and the
    /// window's change after a quiet time.
    pub(crate) fn said(&mut self, now: Duration) -> (bool, Option<Change>) {
        let quiet = self.last.is_none_or(|last| now >= last + QUIET);
        if !quiet || self.asked.is_some() {
            return (false, None);
        }
        self.asked = Some(now);
        self.rates.clear();
        self.since = None;
        (true, self.fit(FIRST))
    }

    /// The other machine answered the round trip.
    pub(crate) fn ponged(&mut self, now: Duration) {
        if let Some(asked) = self.asked.take() {
            self.trip = Some(now.saturating_sub(asked));
        }
    }

    /// `bytes` came at `now`: the window's change by what they say of the link.
    pub(crate) fn came(&mut self, bytes: usize, now: Duration) -> Option<Change> {
        self.last = Some(now);
        let trip = self.trip?;
        let Some(since) = self.since else {
            self.since = Some(now);
            self.got = 0;
            return None;
        };
        self.got += u64::try_from(bytes).unwrap_or(u64::MAX);
        let took = now.saturating_sub(since);
        if took < trip.max(SAMPLE) {
            return None;
        }
        if self.rates.len() == SAMPLES {
            self.rates.remove(0);
        }
        self.rates.push(per_second(self.got, took));
        self.since = Some(now);
        self.got = 0;
        let best = self.rates.iter().copied().max().unwrap_or(0);
        let holds = during(best, trip + SLACK.max(trip / 3));
        self.fit((holds + LATE).clamp(FIRST, MOST))
    }

    /// Makes the window `wanted`, where that is worth a frame.
    fn fit(&mut self, wanted: u64) -> Option<Change> {
        let change = self.window.abs_diff(wanted);
        if change == 0 || (change < STEP && wanted != FIRST) {
            return None;
        }
        let wider = wanted > self.window;
        self.window = wanted;
        let change = u32::try_from(change).unwrap_or(u32::MAX);
        Some(if wider {
            Change::Wider(change)
        } else {
            Change::Narrower(change)
        })
    }
}

/// `bytes` in `took`, as bytes a second.
fn per_second(bytes: u64, took: Duration) -> u64 {
    let took = took.as_micros().max(1);
    u64::try_from(u128::from(bytes) * 1_000_000 / took).unwrap_or(u64::MAX)
}

/// What comes at `rate` bytes a second for `time`.
fn during(rate: u64, time: Duration) -> u64 {
    u64::try_from(u128::from(rate) * time.as_micros() / 1_000_000).unwrap_or(u64::MAX)
}

#[cfg(test)]
mod tests;
