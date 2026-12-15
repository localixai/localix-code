//! A barrier on the machine's answer in the handshake, for revocation in the middle of one
//! (TERM-118 E5.3): `{"holdAnswer":{}}` makes the relay keep the first frame a machine sends a
//! page on the next stream opened (its `IK` message 2); `{"answerHeld":{}}` answers once that
//! frame is held; `{"releaseAnswer":{}}` lets it go on. The test does what it means to in between
//! (removes the page), so the order is the test's, never a race with the clock.

use localixd_conformance::{Failure, Relay, Tamper, Way};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};
use std::time::Duration;

/// How long a held frame waits to be let go before it goes on by itself.
const HELD_AT_MOST: Duration = Duration::from_secs(60);

/// The barrier while it is set: where a held frame says so, and how it is let go.
#[derive(Default)]
pub(crate) struct Hold {
    held: Option<Receiver<SyncSender<()>>>,
    release: Option<SyncSender<()>>,
}

impl Hold {
    /// Sets the relay to hold the next stream's first frame toward the page.
    pub(crate) fn set(&mut self, relay: &Relay) {
        let (tell, held) = sync_channel::<SyncSender<()>>(1);
        let once = AtomicBool::new(false);
        let tamper: Tamper = Arc::new(move |way, index, frame| {
            let first = way == Way::ToBrowser && index == 0;
            if first && !once.swap(true, Ordering::SeqCst) {
                let (release, wait) = sync_channel(1);
                if tell.send(release).is_ok() {
                    // This stream's reader waits here, and only it: the frame goes on when let go.
                    let _let_go = wait.recv_timeout(HELD_AT_MOST);
                }
            }
            vec![frame.to_vec()]
        });
        relay.tamper(Some(tamper));
        self.held = Some(held);
    }

    /// Waits until the frame is held.
    pub(crate) fn wait(&mut self, within: Duration) -> Result<(), Failure> {
        let held = (self.held.take()).ok_or_else(|| Failure("no hold was set".into()))?;
        let release = held
            .recv_timeout(within)
            .map_err(|error| Failure(format!("no answer was held: {error}")))?;
        self.release = Some(release);
        Ok(())
    }

    /// Lets the held frame go on, and carries every later stream as it is.
    pub(crate) fn release(&mut self, relay: &Relay) -> Result<(), Failure> {
        let release = (self.release.take()).ok_or_else(|| Failure("no answer is held".into()))?;
        relay.tamper(None);
        release
            .send(())
            .map_err(|error| Failure(format!("the held answer is gone: {error}")))
    }
}
