//! One stream socket of the link: dialled at the relay's `/v1/stream/<id>` or `/v1/stream/spare`
//! with the account's token and admitted with the device's proof; its frames held, bounded, until
//! the link machine adopts it (a stream the relay asked for, once open; the spare, once its first
//! frame is heard); then the browser's handshake
//! is answered ([`super::answer`]) and, once its key is a device let in here, the stream is
//! served sealed ([`super::sealed`]). Nothing a frame holds is ever logged.

use std::collections::VecDeque;
use std::sync::Arc;
use std::time::Duration;

use localixd_contracts::relay::RECORD_BYTES;
use localixd_e2e::KeyPair;
use localixd_link::{DialFailure, StreamEvent, StreamKey};
use localixd_transport::{DialError, StreamFrames, StreamSender, dial_stream};
use tokio::sync::mpsc;

use super::KeeperMail;
use super::answer::{self, Responder};
use crate::access_log::Via;
use crate::adapters::Mailbox;
use crate::log::Logger;
use crate::relay::{Admission, dial_to};
use crate::trust::TrustHandle;

/// How long a browser has to complete the Noise handshake on an adopted stream (S6).
const HANDSHAKE_WITHIN: Duration = Duration::from_secs(30);
/// Bound on sending a close frame on a stream whose peer stopped reading (S6).
const CLOSE_WITHIN: Duration = Duration::from_secs(2);

/// What the keeper says to a stream.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Order {
    /// A client's stream from now on: answer its handshake.
    Adopt,
    /// Close it (1000), or give its dial up.
    Close,
}

/// One stream to dial.
pub(super) struct Dialing {
    /// The link it belongs to.
    pub generation: u64,
    /// The stream.
    pub key: StreamKey,
    /// Where.
    pub url: String,
    /// Whether it is the spare: its first frame is told, as that is what makes it a client's.
    pub spare: bool,
    /// The account's token for the relay, as it was at the dial.
    pub token: Arc<str>,
    /// The device's admission at the relay.
    pub admission: Admission,
    /// The daemon's identity.
    pub identity: Arc<KeyPair>,
    /// Where what happens is told and asked.
    pub keeper: mpsc::Sender<KeeperMail>,
    /// The shell's mailbox, where a served stream becomes a client connection.
    pub mailbox: Mailbox,
    /// The log.
    pub log: Logger,
    /// The account's trust log: a machine of the account is let in only where its log and this
    /// one agree.
    pub trust: Option<TrustHandle>,
}

impl Dialing {
    /// What answers this stream's browser.
    fn responder(&self) -> Responder {
        Responder {
            identity: Arc::clone(&self.identity),
            keeper: self.keeper.clone(),
            mailbox: self.mailbox.clone(),
            log: self.log,
            trust: self.trust.clone(),
            via: Via::Link,
            link: Some(self.generation),
        }
    }
}

/// Frames heard before they could be taken, bounded at twice a message (S6).
#[derive(Debug, Default)]
pub(super) struct Held {
    frames: VecDeque<Vec<u8>>,
    bytes: usize,
}

impl Held {
    /// Holds one more; false once more than two records wait (before the handshake, S6).
    fn push(&mut self, frame: Vec<u8>) -> bool {
        self.bytes = self.bytes.saturating_add(frame.len());
        self.frames.push_back(frame);
        self.bytes <= RECORD_BYTES.saturating_mul(2)
    }

    /// The oldest held frame.
    pub(super) fn pop(&mut self) -> Option<Vec<u8>> {
        let frame = self.frames.pop_front()?;
        self.bytes = self.bytes.saturating_sub(frame.len());
        Some(frame)
    }
}

/// Starts the stream's task; the sender gives it the keeper's orders.
pub(super) fn spawn(dialing: Dialing) -> mpsc::Sender<Order> {
    let (orders, heard) = mpsc::channel(4);
    tokio::spawn(run(dialing, heard));
    orders
}

async fn run(dialing: Dialing, mut orders: mpsc::Receiver<Order>) {
    let token = &dialing.token;
    let admit = |challenge: &str| dialing.admission.answer(token, challenge, None);
    let to = dial_to(&dialing.url, token, &admit, RECORD_BYTES);
    let dialled = tokio::select! {
        dialled = dial_stream(to) => dialled,
        // Given up (its dial took too long, or the link stopped): nothing was opened.
        _ = orders.recv() => return tell(&dialing, StreamEvent::Ended).await,
    };
    let socket = match dialled {
        Ok(socket) => socket,
        Err(error) => return tell(&dialing, StreamEvent::Failed(failure(error))).await,
    };
    tell(&dialing, StreamEvent::Opened).await;
    let (mut sender, mut frames) = socket.split();
    let mut held = Held::default();
    if hold(&dialing, &mut sender, &mut frames, &mut held, &mut orders).await {
        let responder = dialing.responder();
        let answered = tokio::select! {
            served = tokio::time::timeout(
                HANDSHAKE_WITHIN,
                answer::handshake(&responder, &mut sender, &mut frames, &mut held),
            ) => Some(served),
            // Closed by the keeper mid-handshake (the link stopped or was replaced).
            _ = orders.recv() => None,
        };
        match answered {
            Some(Ok(Some(served))) => {
                let to = super::sealed::To {
                    mailbox: dialing.mailbox.clone(),
                    keeper: dialing.keeper.clone(),
                    log: dialing.log,
                };
                super::sealed::serve(sender, frames, held, served, orders, to).await;
            }
            Some(Ok(None)) => {}
            Some(Err(_late)) => close_bounded(&mut sender, 1008, "no handshake in time").await,
            None => close_bounded(&mut sender, 1000, "").await,
        }
    }
    tell(&dialing, StreamEvent::Ended).await;
}

/// Why a dial failed, as the link machine takes it.
fn failure(error: DialError) -> DialFailure {
    match error {
        DialError::Refused { status } => DialFailure::Status(status),
        DialError::Protocol => DialFailure::Status(426),
        DialError::Closed { code } => DialFailure::Said(format!("closed ({code})")),
        DialError::Failed(said) => DialFailure::Said(said),
    }
}

async fn tell(dialing: &Dialing, event: StreamEvent) {
    let mail = KeeperMail::Stream {
        generation: dialing.generation,
        key: dialing.key,
        event,
    };
    drop(dialing.keeper.send(mail).await);
}

async fn close_bounded(sender: &mut StreamSender, code: u16, reason: &str) {
    drop(tokio::time::timeout(CLOSE_WITHIN, sender.close(code, reason)).await);
}

/// Holds frames until the stream is adopted; false when it ended or was closed first.
async fn hold(
    dialing: &Dialing,
    sender: &mut StreamSender,
    frames: &mut StreamFrames,
    held: &mut Held,
    orders: &mut mpsc::Receiver<Order>,
) -> bool {
    let mut told_first = false;
    loop {
        tokio::select! {
            order = orders.recv() => match order {
                Some(Order::Adopt) => return true,
                Some(Order::Close) | None => {
                    close_bounded(sender, 1000, "").await;
                    return false;
                }
            },
            frame = frames.next() => {
                let Some(frame) = frame else { return false };
                if dialing.spare && !told_first {
                    told_first = true;
                    tell(dialing, StreamEvent::FirstFrame).await;
                }
                if !held.push(frame) {
                    close_bounded(sender, 1008, "too much sent at once").await;
                    return false;
                }
            }
        }
    }
}

/// The next frame: a held one first, then the socket's.
pub(super) async fn next(frames: &mut StreamFrames, held: &mut Held) -> Option<Vec<u8>> {
    match held.pop() {
        Some(frame) => Some(frame),
        None => frames.next().await,
    }
}
