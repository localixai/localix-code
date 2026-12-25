//! A served stream (`docs/channels.md`): every frame from the device is opened into a record of
//! the stream's channels, and what this side sends goes out packed into records, sealed, so the
//! relay carries bytes it cannot read, change, drop, repeat or reorder unseen. The stream's `acp`
//! channel reaches the shell as a client connection of its device, like any other
//! ([`Accepted`]): its messages go to the core in order, the core's answers go back as messages of
//! that channel. Its byte streams are ports and files ([`streams`]); a channel to a service
//! this daemon does not serve is refused `404`; a stream holds one `acp` channel. One reading task opens frames, so a slow core never stops them being
//! read; this one task owns the channels, and while a message waits for the core it reads no
//! further record, which holds the device back through the relay.
//!
//! How it closes: a frame that does not open, `4400 e2e_failed`; a record the channels refuse,
//! `4400 protocol`; the device revoked (the core closed its connection after `access.toml`
//! changed, and the adapters said why first; or it is let in no more as it opens its `acp`
//! channel), `4403 revoked`; no `acp` channel opened in time, `1008`; a device too far behind
//! ([`behind`]), `1001`; the keeper closing the link, `1000`.
//! Nothing a frame holds is ever logged.

mod behind;
mod conn;
mod dial;
mod files;
mod grant;
mod ports;
mod records;
mod send;
mod streams;
#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests;
mod wait;

use std::collections::VecDeque;
use std::io;
use std::sync::Arc;
use std::time::Duration;

use crate::link::KeeperMail;
use localixd_channels::{ChannelId, Endpoint};
use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ids::DeviceId;
use localixd_e2e::wire::Close;
use localixd_e2e::{Body, Opener, Sealer};
use localixd_transport::{StreamFrames, StreamSender};
use tokio::sync::{Notify, mpsc, oneshot};
use tokio::time::Instant;

use super::answer::{ACP, Served};
use super::stream::{Held, Order, close_bounded, next};
use crate::adapters::{Accepted, Mailbox};
use crate::log::Logger;
use crate::reading::Finder;
use crate::shell::Mail;
use crate::twin::Twin;
use conn::{sink, stream};
use send::{Sent, Ways};
use wait::Woke;

/// How many opened records, and how many messages each way, wait before their sender waits (S6).
const QUEUE: usize = 64;
/// How long a stream whose handshake opened no `acp` channel (a pairing's) may go without one: a
/// stream the core does not know hears of no revoke, so it does not go on (S1, S6).
const ACP_WITHIN: Duration = Duration::from_secs(30);

/// How the stream of a device too far behind closes.
const TOO_FAR: Step = Step::Bound(1001, "too far behind");

/// Where a served stream goes.
pub(super) struct To {
    /// The shell's mailbox.
    pub mailbox: Mailbox,
    /// The keeper, which reads a device's grant anew.
    pub keeper: mpsc::Sender<KeeperMail>,
    /// What finds the files its device reads.
    pub find: Finder,
    /// What shows the screens of this machine's devices.
    pub twin: Twin,
    /// The log.
    pub log: Logger,
}

/// The stream's `acp` channel, as the shell's client connection.
struct Conn {
    id: ChannelId,
    /// The connection's input; gone once the device ended the channel.
    to_core: Option<mpsc::Sender<io::Result<String>>>,
    from_core: mpsc::Receiver<String>,
}

/// What one turn of the carrier came to.
enum Step {
    /// Go on.
    Go,
    /// Close the stream at once with this reason.
    Close(Close),
    /// Close the stream at once with this code and reason: it went past a bound.
    Bound(u16, &'static str),
    /// The device was revoked.
    Revoked,
    /// The core let the connection go: the stream ends as it should.
    Done,
    /// The keeper closed the link.
    Bye,
    /// The device left: nothing more to say.
    Over,
}

/// The one task that owns a served stream's channels.
struct Carrier {
    mailbox: Mailbox,
    endpoint: Endpoint,
    sealer: Sealer,
    /// The device's grant, until its `acp` channel is the shell's.
    grant: Option<DeviceGrant>,
    conn: Option<Conn>,
    /// By when the device must have opened its `acp` channel.
    acp_by: Instant,
    /// The `terminals` channel this side opened at the first terminal frame
    /// (`docs/channels.md`, "Services"): frames go there, beside the `acp` channel, so a key's
    /// echo never waits behind a long answer.
    terminals: Option<ChannelId>,
    /// The device's `tcp` and `screen` channels.
    ports: ports::Ports,
    /// The device's `files` channels.
    files: files::Files,
    /// What finds the file of each.
    find: Finder,
    /// What shows a device's screen.
    twin: Twin,
    /// What the ports' and the files' tasks say, and where.
    streams: (streams::Tell, mpsc::Receiver<streams::StreamEvent>),
    /// Told by the shell that grants changed: what is open is held to them again.
    regranted: Arc<Notify>,
    /// The device, whose grant a port's or a file's open reads anew.
    device: DeviceId,
    /// The keeper, which reads it.
    keeper: mpsc::Sender<KeeperMail>,
    /// Messages of the `acp` channel waiting for the core to take them.
    inbound: VecDeque<Vec<u8>>,
    bodies: mpsc::Receiver<Body>,
    /// What waits for the device's credit, and by when some must have left.
    behind: behind::Behind,
    ways: Ways,
}

/// Serves the stream until either end closes it.
pub(super) async fn serve(
    mut sender: StreamSender,
    frames: StreamFrames,
    held: Held,
    served: Served,
    orders: mpsc::Receiver<Order>,
    to: To,
) {
    let Served {
        grant,
        channel,
        endpoint,
        acp,
    } = served;
    let device = grant.device.clone();
    let (sealer, opener) = channel.split();
    let (to_bodies, bodies) = mpsc::channel(QUEUE);
    let (failed, failure) = oneshot::channel();
    let reader = tokio::spawn(read(frames, held, opener, to_bodies, failed));
    let ways = Ways {
        failure,
        revoked: None,
        orders,
        device: grant.device.to_string(),
    };
    let streams = streams::queue();
    let mut carrier = Carrier {
        mailbox: to.mailbox.clone(),
        endpoint,
        sealer,
        grant: Some(grant),
        conn: None,
        acp_by: Instant::now() + ACP_WITHIN,
        terminals: None,
        ports: ports::Ports::new(streams.0.clone()),
        files: files::Files::new(streams.0.clone()),
        streams,
        find: to.find,
        twin: to.twin,
        regranted: Arc::default(),
        device,
        keeper: to.keeper,
        inbound: VecDeque::new(),
        bodies,
        behind: behind::Behind::default(),
        ways,
    };
    let connected = match acp {
        Some((id, first)) => {
            carrier.inbound.extend(first);
            carrier.connect(id).await
        }
        None => true,
    };
    if connected {
        carrier.run(&mut sender, &to.log).await;
    }
    reader.abort();
}

/// The device's frames opened, in order, to the carrier; a frame that does not open says so on
/// `failed` and ends this way. The device leaving ends it too.
async fn read(
    mut frames: StreamFrames,
    mut held: Held,
    mut opener: Opener,
    to_carrier: mpsc::Sender<Body>,
    failed: oneshot::Sender<()>,
) {
    loop {
        let Some(frame) = next(&mut frames, &mut held).await else {
            return;
        };
        let Ok(body) = opener.open(frame) else {
            let _gone = failed.send(());
            return;
        };
        if to_carrier.send(body).await.is_err() {
            return;
        }
    }
}

impl Carrier {
    /// Makes the `acp` channel `id` a client connection of the device for the shell.
    async fn connect(&mut self, id: ChannelId) -> bool {
        let Some(grant) = self.grant.take() else {
            return false;
        };
        let (to_core, from_device) = mpsc::channel(QUEUE);
        let (to_device, from_core) = mpsc::channel(QUEUE);
        let (revoke, revoked) = oneshot::channel();
        let accepted = Accepted {
            lines: (Box::pin(sink(to_device)), Box::pin(stream(from_device))),
            grant,
            ends_daemon: false,
            revoke: Some(revoke),
            regranted: Some(Arc::clone(&self.regranted)),
            listener: false,
        };
        if self.mailbox.send(Mail::Open(accepted)).await.is_err() {
            return false;
        }
        self.ways.revoked = Some(revoked);
        self.conn = Some(Conn {
            id,
            to_core: Some(to_core),
            from_core,
        });
        true
    }

    async fn run(&mut self, sender: &mut StreamSender, log: &Logger) {
        loop {
            let step = self.step().await;
            let ended = match step {
                Step::Go => false,
                Step::Bye => {
                    sender.close_now(1000, "");
                    true
                }
                Step::Close(close) => {
                    send::close_now(sender, close, log);
                    true
                }
                Step::Bound(code, reason) => {
                    send::bound(sender, code, reason, log);
                    true
                }
                Step::Revoked => {
                    send::revoke(sender, &self.ways.device, log);
                    true
                }
                Step::Done => {
                    self.flush(sender, log).await;
                    close_bounded(sender, 1000, "").await;
                    true
                }
                Step::Over => true,
            };
            if ended || matches!(self.flush(sender, log).await, Sent::Over) {
                return;
            }
        }
    }

    /// Seals and sends every record ready.
    async fn flush(&mut self, sender: &mut StreamSender, log: &Logger) -> Sent {
        let before = self.unsent();
        let Self {
            endpoint,
            sealer,
            ways,
            ..
        } = self;
        let sent = send::records(
            sender,
            sealer,
            || endpoint.session().next_record(),
            (ways, log),
        )
        .await;
        self.streams_sent();
        let after = self.unsent();
        self.behind.flushed((before, after), Instant::now());
        sent
    }

    /// Waits for the next thing to do and does it.
    async fn step(&mut self) -> Step {
        match self.woke().await {
            Woke::Failed(true) => Step::Close(Close::Failed),
            Woke::Failed(false) | Woke::Body(None) => Step::Over,
            Woke::Revoked(true) => Step::Revoked,
            Woke::Revoked(false) | Woke::Order(Some(Order::Adopt)) | Woke::Stream(None) => Step::Go,
            Woke::Order(Some(Order::Close) | None) => Step::Bye,
            Woke::Silent => Step::Bound(1008, "no acp in time"),
            Woke::Late => TOO_FAR,
            Woke::Regranted => {
                self.regrant();
                Step::Go
            }
            Woke::Room(permit) => self.hand_on(permit),
            Woke::Body(Some(body)) => self.take(&body).await,
            Woke::Line(Some(text)) => self.answer(&text),
            Woke::Line(None) => self.core_gone(),
            Woke::Stream(Some(event)) => {
                self.stream_event(event);
                Step::Go
            }
        }
    }

    /// Gives the core the next message waiting for it.
    fn hand_on(&mut self, permit: Option<mpsc::OwnedPermit<io::Result<String>>>) -> Step {
        let Some(body) = self.inbound.pop_front() else {
            return Step::Go;
        };
        let Ok(text) = String::from_utf8(body) else {
            return Step::Close(Close::Failed);
        };
        if let Some(permit) = permit {
            permit.send(Ok(text));
        }
        Step::Go
    }

    /// The core let the connection go: revoked when the adapters said so first.
    fn core_gone(&mut self) -> Step {
        let revoked = self
            .ways
            .revoked
            .as_mut()
            .is_some_and(|said| said.try_recv().is_ok());
        if revoked { Step::Revoked } else { Step::Done }
    }
}
