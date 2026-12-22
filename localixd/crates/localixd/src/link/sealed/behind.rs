//! How far behind a stream's device may fall (S6). The carrier takes what the core says at once
//! and sends it as the device grants credit (`docs/channels.md`, "Credit"), so the shell's own
//! bounds on a slow client (`crate::adapters`) never see this one: the carrier holds it to the
//! same. A device that stops granting credit, or falls further behind than is kept for it, is let
//! go, and comes back to its cursors.

use tokio::time::Instant;

use super::Carrier;
use crate::adapters::{LATEST, MOST_BEHIND};

/// Since when nothing has left of what waits for the device's credit.
#[derive(Debug, Default)]
pub(super) struct Behind {
    /// By when some of it must have left; none while nothing waits.
    by: Option<Instant>,
}

impl Behind {
    /// After a flush at `now`: `before` bytes waited and `after` still do. Any that left give the
    /// device its time again.
    pub(super) fn flushed(&mut self, (before, after): (usize, usize), now: Instant) {
        let left = after < before;
        self.by = (after > 0).then(|| match self.by {
            Some(by) if !left => by,
            Some(_) | None => now + LATEST,
        });
    }

    /// Resolves once the device's time is over; pending while nothing waits.
    pub(super) async fn late(&self) {
        match self.by {
            Some(by) => tokio::time::sleep_until(by).await,
            None => std::future::pending().await,
        }
    }
}

impl Carrier {
    /// Bytes of the `acp` and `terminals` channels given and not sent yet; a port's are bounded
    /// by its window.
    pub(super) fn unsent(&mut self) -> usize {
        let acp = self.conn.as_ref().map(|conn| conn.id);
        let session = self.endpoint.session();
        ([acp, self.terminals].into_iter().flatten())
            .map(|id| session.pending(id))
            .sum()
    }

    /// Whether more waits for the device than is kept for one.
    pub(super) fn too_far(&mut self) -> bool {
        self.unsent() > MOST_BEHIND
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// "a slow device that takes some keeps its stream; one that takes nothing has the same time,
    /// whatever more is given to it"
    #[tokio::test(start_paused = true)]
    async fn only_bytes_that_left_give_more_time() {
        let mut behind = Behind::default();
        let start = Instant::now();
        behind.flushed((100, 100), start);
        assert_eq!(behind.by, Some(start + LATEST));
        let later = start + LATEST / 2;
        behind.flushed((300, 300), later);
        assert_eq!(behind.by, Some(start + LATEST), "nothing left");
        behind.flushed((300, 299), later);
        assert_eq!(behind.by, Some(later + LATEST), "some left");
        behind.flushed((299, 0), later);
        assert_eq!(behind.by, None, "nothing waits");
    }
}
