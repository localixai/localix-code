//! The account's trust log as `serve` keeps it (`docs/trust.md`): one task, the keeper
//! ([`keeper`]), owns this machine's copy of the log (`localixd-trust`) and the enrolments in
//! flight, and is the only one that writes `trust/log.json` ([`store`]). It reads the log from the
//! relay (`GET /v1/log`) whenever the relay or another device says it grew, posts the entries this
//! machine signs (`POST /v1/log`), writes the first entry when the account has none, and asks to
//! join when the account has a log without this machine. Enrolment frames come and go on the
//! link (`crate::link`). What it learns reaches the rest of the daemon three ways: access is read
//! again (a removed device's connections end at once), the core is told (`_ai.localix/trust/*`),
//! and a watch holds the log for the handshakes between the account's devices ([`TrustHandle`]).
//! One timer, for the enrolments' next due moment (E5).

mod api;
mod change;
mod enrol;
mod fetch;
mod grown;
mod keeper;
mod kept;
mod keys;
mod store;
#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests;
mod view;

use std::sync::Arc;
use std::time::Duration;

use localixd_core::{AccountAnswer, TrustAsk};
use localixd_trust::{Head, Log, Standing};
use tokio::sync::{mpsc, oneshot, watch};

pub(crate) use fetch::SIGNED_OUT;
pub use keeper::{TrustSetup, start};
pub(crate) use store::known;
pub use store::{AccountDevice, LOG_FILE, TRUST_FOLDER, devices};

/// How many messages wait for the keeper before their sender waits (S6).
const QUEUE: usize = 64;
/// How long a handshake waits for the keeper to catch up with a device further on.
const CATCH_UP_WITHIN: Duration = Duration::from_secs(10);
/// What a call is told when the keeper is gone (the daemon ending).
const GONE: &str = "the trust log's keeper has stopped";

/// What the keeper is told.
#[derive(Debug)]
pub(crate) enum TrustMail {
    /// A call of `_ai.localix/trust/*`.
    Ask {
        /// The call.
        call: TrustAsk,
        /// Where its answer goes.
        reply: oneshot::Sender<AccountAnswer>,
    },
    /// A text frame the relay sent on the link: the log grew, or an enrolment's step.
    Relay(String),
    /// A new link is open: the relay is yet to say on it where the log stands.
    Opened,
    /// The relay closed the link, whichever its code: the log says whether this machine was
    /// removed or never let in.
    Closed,
    /// Where another device of the account says its log stands, in a handshake: the keeper
    /// catches up when it is further on and names a split; the standing after that is answered.
    Peer {
        /// The other device's head.
        head: Head,
        /// The standing once caught up.
        reply: oneshot::Sender<Standing>,
    },
}

/// The log as the keeper holds it now: what a handshake between the account's devices reads.
#[derive(Debug, Clone, Default)]
pub struct TrustNow {
    /// The log; empty while none is held.
    pub log: Arc<Log>,
}

/// The keeper's address: its calls, and the log as it is now.
#[derive(Debug, Clone)]
pub struct TrustHandle {
    mail: mpsc::Sender<TrustMail>,
    now: watch::Receiver<TrustNow>,
}

/// The keeper's side of a [`TrustHandle`], until [`start`] takes it.
#[derive(Debug)]
pub struct TrustInbox {
    mail: mpsc::Receiver<TrustMail>,
    now: watch::Sender<TrustNow>,
}

/// A handle and the inbox it reaches: made first, so the link can hold the handle before the
/// keeper, which needs the link, starts.
#[must_use]
pub fn handle() -> (TrustHandle, TrustInbox) {
    let (mail, inbox) = mpsc::channel(QUEUE);
    let (now, watching) = watch::channel(TrustNow::default());
    (
        TrustHandle {
            mail,
            now: watching,
        },
        TrustInbox { mail: inbox, now },
    )
}

impl TrustHandle {
    /// Asks the keeper `call` and waits for its answer.
    pub async fn ask(&self, call: TrustAsk) -> AccountAnswer {
        let (reply, answer) = oneshot::channel();
        if self
            .mail
            .send(TrustMail::Ask { call, reply })
            .await
            .is_err()
        {
            return AccountAnswer::Failed(GONE.to_owned());
        }
        answer
            .await
            .unwrap_or_else(|_gone| AccountAnswer::Failed(GONE.to_owned()))
    }

    /// Hands the keeper a text frame of the link that is about the trust log.
    pub(crate) async fn relay(&self, text: String) {
        drop(self.mail.send(TrustMail::Relay(text)).await);
    }

    /// Tells the keeper a new link is open, however the one before it ended: its frames come after.
    pub(crate) async fn opened(&self) {
        drop(self.mail.send(TrustMail::Opened).await);
    }

    /// Tells the keeper the relay closed the link.
    pub(crate) async fn closed(&self) {
        drop(self.mail.send(TrustMail::Closed).await);
    }

    /// Where this machine stands with a device that says `head`, once caught up with it; a
    /// keeper that does not answer in time leaves the standing as the log held now says it.
    pub(crate) async fn peer(&self, head: Head) -> Standing {
        let (reply, answer) = oneshot::channel();
        let asked = self
            .mail
            .send(TrustMail::Peer { head, reply })
            .await
            .is_ok();
        if asked && let Ok(Ok(standing)) = tokio::time::timeout(CATCH_UP_WITHIN, answer).await {
            return standing;
        }
        self.now().log.standing(&head)
    }

    /// The log as it is now.
    #[must_use]
    pub fn now(&self) -> TrustNow {
        self.now.borrow().clone()
    }

    /// The Noise key of the log's device `device` (32 hex characters), if the log holds it.
    #[must_use]
    pub fn noise_of(&self, device: &str) -> Option<[u8; 32]> {
        let now = self.now();
        let state = now.log.state()?;
        let id = localixd_trust::KeyId::parse(device)?;
        state.devices().get(&id).map(|known| known.record.noise)
    }
}

/// Whether a text frame of the link is the trust keeper's: the log grew, or an enrolment's step.
#[must_use]
pub fn is_trust_frame(text: &str) -> bool {
    ["{\"log\"", "{\"enroll\""]
        .iter()
        .any(|start| text.starts_with(start))
}
