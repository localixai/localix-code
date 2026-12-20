//! A served stream (`docs/channels.md`): every frame from the device is opened into a record of
//! the stream's channels, and what this side sends goes out packed into records, sealed, so the
//! relay carries bytes it cannot read, change, drop, repeat or reorder unseen. The stream's `acp`
//! channel reaches the shell as a client connection of its device, like any other
//! ([`Accepted`]): its messages go to the core in order, the core's answers go back as messages of
//! that channel. A channel to a service this daemon does not serve is refused `404`; a stream
//! holds one `acp` channel. One reading task opens frames, so a slow core never stops them being
//! read; this one task owns the channels, and while a message waits for the core it reads no
//! further record, which holds the device back through the relay.
//!
//! How it closes: a frame that does not open, `4400 e2e_failed`; a record the channels refuse,
//! `4400 protocol`; the device revoked (the core closed its connection after `access.toml`
//! changed, and the adapters said why first), `4403 revoked`; the keeper closing the link, `1000`.
//! Nothing a frame holds is ever logged.

mod conn;
mod ports;
mod records;
mod send;

use std::collections::VecDeque;
use std::io;

use crate::link::KeeperMail;
use localixd_channels::{ChannelId, Endpoint};
use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ids::DeviceId;
use localixd_e2e::wire::Close;
use localixd_e2e::{Opener, Sealer};
use localixd_transport::{StreamFrames, StreamSender};
use tokio::sync::{mpsc, oneshot};

use super::answer::{ACP, Served};
use super::stream::{Held, Order};
use crate::adapters::{Accepted, Mailbox};
use crate::log::Logger;
use crate::shell::Mail;
use conn::{recv, reserve, sink, stream};
use send::{Sent, Ways};

/// How many opened records, and how many messages each way, wait before their sender waits (S6).
const QUEUE: usize = 64;

/// Where a served stream goes.
pub(super) struct To {
    /// The shell's mailbox.
    pub mailbox: Mailbox,
    /// The keeper, which reads a device's grant anew.
    pub keeper: mpsc::Sender<KeeperMail>,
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
    /// The device was revoked.
    Revoked,
    /// The core let the connection go: the stream ends as it should.
    Done,
    /// The keeper closed the link.
    Bye,
    /// The device left: nothing more to say.
    Over,
}

/// What woke the carrier.
enum Woke {
    Failed(bool),
    Revoked(bool),
    Order(Option<Order>),
    Room(Option<mpsc::OwnedPermit<io::Result<String>>>),
    Body(Option<Vec<u8>>),
    Line(Option<String>),
    Port(Option<ports::PortEvent>),
}

/// The one task that owns a served stream's channels.
struct Carrier {
    mailbox: Mailbox,
    endpoint: Endpoint,
    sealer: Sealer,
    /// The device's grant, until its `acp` channel is the shell's.
    grant: Option<DeviceGrant>,
    conn: Option<Conn>,
    /// The `terminals` channel this side opened at the first terminal frame
    /// (`docs/channels.md`, "Services"): frames go there, beside the `acp` channel, so a key's
    /// echo never waits behind a long answer.
    terminals: Option<ChannelId>,
    /// The device's `tcp` channels to this machine's ports.
    ports: ports::Ports,
    /// The device, whose grant a port's open reads anew.
    device: DeviceId,
    /// The keeper, which reads it.
    keeper: mpsc::Sender<KeeperMail>,
    /// Messages of the `acp` channel waiting for the core to take them.
    inbound: VecDeque<Vec<u8>>,
    bodies: mpsc::Receiver<Vec<u8>>,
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
    let mut carrier = Carrier {
        mailbox: to.mailbox.clone(),
        endpoint,
        sealer,
        grant: Some(grant),
        conn: None,
        terminals: None,
        ports: ports::Ports::new(),
        device,
        keeper: to.keeper,
        inbound: VecDeque::new(),
        bodies,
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
    to_carrier: mpsc::Sender<Vec<u8>>,
    failed: oneshot::Sender<()>,
) {
    loop {
        let frame = match held.pop() {
            Some(frame) => frame,
            None => match frames.next().await {
                Some(frame) => frame,
                None => return,
            },
        };
        let Ok(body) = opener.open(frame) else {
            let _gone = failed.send(());
            return;
        };
        if to_carrier.send(body.into_vec()).await.is_err() {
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
                Step::Revoked => {
                    send::revoke(sender, &self.ways.device, log);
                    true
                }
                Step::Done => {
                    self.flush(sender, log).await;
                    send::end(sender).await;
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
        self.ports_sent();
        sent
    }

    /// Waits for the next thing to do and does it.
    async fn step(&mut self) -> Step {
        match self.woke().await {
            Woke::Failed(true) => Step::Close(Close::Failed),
            Woke::Failed(false) | Woke::Body(None) => Step::Over,
            Woke::Revoked(true) => Step::Revoked,
            Woke::Revoked(false) | Woke::Order(Some(Order::Adopt)) | Woke::Port(None) => Step::Go,
            Woke::Order(Some(Order::Close) | None) => Step::Bye,
            Woke::Room(permit) => self.hand_on(permit),
            Woke::Body(Some(body)) => self.take(&body).await,
            Woke::Line(Some(text)) => self.answer(&text),
            Woke::Line(None) => self.core_gone(),
            Woke::Port(Some(event)) => {
                self.port_event(event);
                Step::Go
            }
        }
    }

    /// What comes first: the reader's failure, a revocation, the keeper's word, room in the
    /// core's input for a waiting message, an opened record (none while a message waits), or the
    /// core's answer.
    async fn woke(&mut self) -> Woke {
        let waiting = !self.inbound.is_empty();
        let (to_core, from_core) = match self.conn.as_mut() {
            Some(conn) => (conn.to_core.clone(), Some(&mut conn.from_core)),
            None => (None, None),
        };
        tokio::select! {
            biased;
            failed = &mut self.ways.failure => Woke::Failed(failed.is_ok()),
            revoked = send::revoked(&mut self.ways.revoked) => Woke::Revoked(revoked),
            order = self.ways.orders.recv() => Woke::Order(order),
            permit = reserve(to_core.as_ref()), if waiting => Woke::Room(permit),
            body = self.bodies.recv(), if !waiting => Woke::Body(body),
            line = recv(from_core) => Woke::Line(line),
            event = self.ports.events.recv() => Woke::Port(event),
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
