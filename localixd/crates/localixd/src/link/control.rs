//! The link's own socket: dialled at the relay's `/v1/link` with the account's token, admitted
//! with this device's proof and then the machine's hello (its name and host name read anew at each
//! dial, the daemon's version, its Noise key, how it admits the account's devices and what it runs
//! on), then watched: every text frame, ping and pong is
//! told to the keeper, whose link machine keeps the silence deadline, and the end however it
//! comes, a close by its code. The relay's frames about the account's trust log, and a close,
//! which may say this device is not or no longer in it, go to the trust keeper too
//! (`crate::trust`); what the daemon says on the link (a renewed token, an enrolment's step) is
//! sent between reads. The keeper gives a dial up, or drops the link, by aborting this
//! task: the socket goes with it, with no close handshake to wait on.

use std::sync::Arc;

use localixd_contracts::relay::Platform;
use localixd_link::frames::{Hello, hello};
use localixd_link::{Control, DialFailure, DialId};
use localixd_transport::{ControlEvent, DialError, dial_control};
use tokio::sync::mpsc;
use tokio::task::AbortHandle;

use super::KeeperMail;
use crate::relay::{Admission, dial_to};
use crate::trust::TrustHandle;

/// The most a frame on the link may hold: it carries the relay's short texts and nothing else.
const CONTROL_BYTES: usize = 64 * 1024;

/// One dial of the link.
pub(super) struct Dialing {
    /// The link it belongs to.
    pub generation: u64,
    /// The dial.
    pub dial: DialId,
    /// Where.
    pub url: String,
    /// The account's token for the relay, as it was at the dial.
    pub token: Arc<str>,
    /// The device's admission at the relay.
    pub admission: Admission,
    /// The daemon's Noise key, said in the hello.
    pub noise: [u8; 32],
    /// How the machine admits the account's devices, said in the hello.
    pub admits: localixd_contracts::relay::Admission,
    /// Where what happens is told.
    pub keeper: mpsc::Sender<KeeperMail>,
    /// The frames the daemon says on the link once it is open.
    pub outgoing: mpsc::Receiver<String>,
    /// Where the relay's frames about the account's trust log go (`{"log"…}`, `{"enroll"…}`),
    /// besides the link machine, which hears every frame as a sign of life.
    pub trust: Option<TrustHandle>,
}

/// Starts the dial on a task of its own; the handle aborts it.
pub(super) fn spawn(dialing: Dialing) -> AbortHandle {
    tokio::spawn(run(dialing)).abort_handle()
}

#[expect(
    clippy::cognitive_complexity,
    reason = "over the limit when the lint came (2026-12-23); split when it next changes"
)]
async fn run(dialing: Dialing) {
    let Dialing {
        generation,
        dial,
        url,
        token,
        admission,
        noise,
        admits,
        keeper,
        mut outgoing,
        trust,
    } = dialing;
    let say = |event| {
        let keeper = keeper.clone();
        async move {
            keeper
                .send(KeeperMail::Control {
                    generation,
                    dial,
                    event,
                })
                .await
                .is_ok()
        }
    };
    let Some(facts) = crate::machine::facts().await else {
        let said = "the machine's name could not be read".to_owned();
        say(Control::Failed(DialFailure::Said(said))).await;
        return;
    };
    let hello = hello(&Hello {
        name: facts.name.as_str().to_owned(),
        hostname: facts.hostname,
        version: env!("CARGO_PKG_VERSION").to_owned(),
        noise,
        admission: admits,
        platform: Platform::of(std::env::consts::OS),
    });
    let admit = |challenge: &str| admission.answer(&token, challenge, Some(&hello));
    let mut socket = match dial_control(dial_to(&url, &token, &admit, CONTROL_BYTES)).await {
        Ok(socket) => socket,
        Err(error) => {
            say(failure(error)).await;
            return;
        }
    };
    if !say(Control::Opened).await {
        return;
    }
    if let Some(trust) = &trust {
        trust.opened().await;
    }
    loop {
        let heard = tokio::select! {
            heard = socket.next() => heard,
            Some(text) = outgoing.recv() => {
                // A frame that cannot be said is lost with the link, whose end the next read
                // tells.
                drop(socket.send(text).await);
                continue;
            }
        };
        if let (ControlEvent::Text(text), Some(trust)) = (&heard, &trust)
            && crate::trust::is_trust_frame(text)
        {
            trust.relay(text.clone()).await;
        }
        if let (ControlEvent::Closed(_), Some(trust)) = (&heard, &trust) {
            trust.closed().await;
        }
        let (event, last) = match heard {
            ControlEvent::Text(text) => (Control::Text(text), false),
            ControlEvent::Heard => (Control::Heard, false),
            ControlEvent::Closed(code) => (Control::Closed(code), true),
            ControlEvent::Ended(reason) => (Control::Ended(reason), true),
        };
        if !say(event).await || last {
            return;
        }
    }
}

/// A dial that gave no socket, as the link machine takes it: a relay of another protocol is its
/// 426, a close before the admission its code.
fn failure(error: DialError) -> Control {
    match error {
        DialError::Refused { status } => Control::Failed(DialFailure::Status(status)),
        DialError::Protocol => Control::Failed(DialFailure::Status(426)),
        DialError::Closed { code } => Control::Closed(code),
        DialError::Failed(said) => Control::Failed(DialFailure::Said(said)),
    }
}
