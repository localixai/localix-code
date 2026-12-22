//! What the core says to one connection, on the shell's side of the connection's outbox. The
//! shell is one task for every connection, so it never waits for one (P2): a frame the outbox has
//! no room for waits here, in order, and goes on once there is room, while the shell waits for
//! its next mail. A connection too far behind is given up (S6, [`TooFar`]): a client then comes
//! back and resumes from its cursor, which costs less than a daemon that holds what it missed.

use std::collections::VecDeque;
use std::time::Duration;

use localixd_acp::{Busy, Outbox};
use localixd_contracts::frame::{ToClient, ToHarness};
use localixd_contracts::json::Json;
use serde_json::Value;
use tokio::time::Instant;

/// How long a connection something waits for may take nothing before it is given up: a phone
/// between two networks takes bytes again within it.
pub const STANDS_STILL: Duration = Duration::from_secs(10);

/// How long a frame may wait for a connection that does take bytes: one so far behind sees what
/// is now sooner by coming back. Time and not size decides, since a client that asks for a long
/// history is sent all of it at once, and must get on with it before it is judged.
pub const LATEST: Duration = Duration::from_secs(60);

/// The most that may wait for one connection, in bytes: several of the longest histories a
/// session keeps. What clients are told is text they share with the session's stream, so what
/// waits costs little until the stream has given that text up.
pub const MOST_BEHIND: usize = 64 * 1024 * 1024;

/// A connection fell further behind than is kept for it.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct TooFar;

/// A frame that may wait, by how much of memory it holds then.
pub(super) trait Waits {
    fn bytes(&self) -> usize;
}

impl Waits for ToClient {
    fn bytes(&self) -> usize {
        match self {
            Self::Answer { result, .. } => result.as_ref().map_or(0, |said| said.as_str().len()),
            Self::Notify { params, .. } => params.as_str().len(),
            Self::Ask { params, .. } => written(params),
            Self::Withdraw(_) => 0,
        }
    }
}

impl Waits for ToHarness {
    fn bytes(&self) -> usize {
        match self {
            Self::Request { params, .. } | Self::Notify { params, .. } => written(params),
            Self::Answer { result, .. } => result.as_ref().map_or(0, written),
            Self::Initialize { .. } | Self::Withdraw(_) => 0,
        }
    }
}

/// How long `value` is as text: only a frame that waits is weighed, so its cost is a slow
/// connection's alone.
fn written(value: &Value) -> usize {
    Json::from(value).as_str().len()
}

/// One connection's outbox and what waits for room in it.
pub(super) struct Toward<F> {
    outbox: Outbox<F>,
    /// What waits, oldest first, each since when.
    waiting: VecDeque<(Instant, F)>,
    /// The bytes of what waits.
    bytes: usize,
    /// While something waits: how many lines its transport had taken when this was last looked
    /// at, and by when it must have taken another.
    watched: Option<(u64, Instant)>,
}

impl<F: Waits> Toward<F> {
    pub(super) const fn new(outbox: Outbox<F>) -> Self {
        Self {
            outbox,
            waiting: VecDeque::new(),
            bytes: 0,
            watched: None,
        }
    }

    /// Ends the connection now, nothing more written.
    pub(super) fn cut(&self) {
        self.outbox.cut();
    }

    /// Sends a frame, after all that waits.
    pub(super) fn send(&mut self, frame: F) -> Result<(), TooFar> {
        let frame = if self.waiting.is_empty() {
            match self.outbox.try_send(frame) {
                Ok(()) | Err(Busy::Gone) => return Ok(()),
                Err(Busy::Full(frame)) => frame,
            }
        } else if self.bytes > MOST_BEHIND {
            return Err(TooFar);
        } else {
            frame
        };
        self.bytes += frame.bytes();
        self.waiting.push_back((Instant::now(), frame));
        self.watch()
    }

    /// Sends what waits while there is room for it.
    pub(super) fn go_on(&mut self) -> Result<(), TooFar> {
        while let Some((since, frame)) = self.waiting.pop_front() {
            let bytes = frame.bytes();
            match self.outbox.try_send(frame) {
                Ok(()) => self.bytes = self.bytes.saturating_sub(bytes),
                Err(Busy::Full(frame)) => {
                    self.waiting.push_front((since, frame));
                    break;
                }
                Err(Busy::Gone) => {
                    self.waiting.clear();
                    self.bytes = 0;
                }
            }
        }
        self.watch()
    }

    /// Whether a connection something waits for still takes what is written to it, and soon
    /// enough.
    fn watch(&mut self) -> Result<(), TooFar> {
        let Some((oldest, _)) = self.waiting.front() else {
            self.watched = None;
            return Ok(());
        };
        let (taken, now) = (self.outbox.written(), Instant::now());
        if *oldest + LATEST <= now {
            return Err(TooFar);
        }
        match self.watched {
            Some((before, due)) if before == taken => {
                if due <= now {
                    return Err(TooFar);
                }
            }
            Some(_) | None => self.watched = Some((taken, now + STANDS_STILL)),
        }
        Ok(())
    }

    /// Waits until there may be room, or the connection is too late: which, [`Self::go_on`]
    /// says. Pending while nothing waits.
    async fn room(&self) {
        let (Some((_, still)), Some((oldest, _))) = (self.watched, self.waiting.front()) else {
            return std::future::pending().await;
        };
        let due = still.min(*oldest + LATEST);
        // Late or gone, `go_on` finds out.
        let _room = tokio::time::timeout_at(due, self.outbox.room()).await;
    }

    /// Sends what waits and closes the connection once it is out: the daemon ends.
    pub(super) async fn close(&mut self) {
        while let Some((_, frame)) = self.waiting.pop_front() {
            if self.outbox.send(frame).await.is_err() {
                return;
            }
        }
        // One gone already has nothing left to close.
        let _gone = self.outbox.close().await;
    }
}

/// Waits until any connection something waits for is to go on ([`Toward::go_on`]); pending while
/// nothing waits for any. Safe to drop at any await.
pub(super) async fn room<'a, F: Waits + 'a>(all: impl Iterator<Item = &'a Toward<F>>) {
    let behind: Vec<_> = all
        .filter(|toward| !toward.waiting.is_empty())
        .map(|toward| Box::pin(toward.room()))
        .collect();
    if behind.is_empty() {
        return std::future::pending().await;
    }
    futures::future::select_all(behind).await;
}

#[cfg(test)]
mod tests;
