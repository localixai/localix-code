//! A served stream's `tcp` channels (`docs/channels.md`, "Services", "Ports"): each a connection to
//! a port on this machine's loopback, either of its addresses, a preview of a site the person is
//! building seen on another device. A device may open one when it may run a shell here, as access's
//! files say at the open (S1): from that shell it could reach the port anyway, so the channel gives
//! it nothing more. Once it may not, by the files as they are when grants change, its open ports
//! close, `RESET 403`. The channel is answered once that is known and the port answers: `ACCEPT`,
//! `REJECT 403` for a device that may not, `REJECT 502` when nothing listens. Bytes pass both ways
//! with the channel's credit: what the device sent is granted back once written to the socket, and
//! the socket is read only while the channel holds less than its window unsent, so a slow device
//! holds back only its own port.

use std::collections::BTreeMap;
use std::net::{Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use localixd_channels::ChannelId;
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::TcpStream;
use tokio::sync::{Semaphore, mpsc};
use tokio::task::JoinHandle;

use localixd_contracts::access::{Capability, DeviceGrant};

use crate::link::Ask;
use crate::link::answer::ask;

/// How much of a socket's output may wait unsent on its channel: the channel's window.
const WINDOW: usize = localixd_channels::INITIAL_WINDOW as usize;
/// The most read from a socket at once: one channel frame's data.
const CHUNK: usize = 16_384;
/// How long a port has to answer before the channel is refused.
const CONNECT_WITHIN: Duration = Duration::from_secs(5);
/// A device that may not run a shell here.
const NOT_ALLOWED: Refusal = (403, "not allowed");
/// A port nothing answers on.
const NOTHING: Refusal = (502, "nothing answers on the port");
/// How many events and writes wait for their taker.
const QUEUE: usize = 64;

/// Why a channel is refused: its code and reason.
pub(super) type Refusal = (u16, &'static str);

/// Whether the device may open a port now, as access's files say.
pub(super) type May = std::pin::Pin<Box<dyn Future<Output = bool> + Send>>;

/// What a port's task tells the carrier.
pub(super) enum PortEvent {
    /// The port answered, or why the channel is refused.
    Connected(ChannelId, Result<(), Refusal>),
    /// Bytes the socket gave.
    Read(ChannelId, Vec<u8>),
    /// Bytes of the device's written to the socket: their credit goes back.
    Wrote(ChannelId, usize),
    /// The socket sends no more, while the device still may: an idle connection its server let go.
    Ended(ChannelId),
    /// The socket ended both ways.
    Closed(ChannelId),
    /// Whether the device may still have ports open, its grant read again.
    Granted(bool),
}

struct Port {
    to_socket: Option<mpsc::Sender<Vec<u8>>>,
    room: Arc<Semaphore>,
    /// Bytes handed to the channel and not sent yet, as of the last flush.
    held: usize,
    task: JoinHandle<()>,
}

/// The stream's open ports.
pub(super) struct Ports {
    open: BTreeMap<ChannelId, Port>,
    events_tx: mpsc::Sender<PortEvent>,
    /// What the ports' tasks say, for the carrier to take.
    pub(super) events: mpsc::Receiver<PortEvent>,
}

impl Ports {
    /// No port open.
    pub(super) fn new() -> Self {
        let (events_tx, events) = mpsc::channel(QUEUE);
        Self {
            open: BTreeMap::new(),
            events_tx,
            events,
        }
    }

    /// The device opened `tcp` channel `id` with `params`: its port dialled, or why not, as the
    /// channel's refusal.
    pub(super) fn open(&mut self, id: ChannelId, params: &[u8], may: May) -> Result<(), Refusal> {
        let port = port_of(params).ok_or((400, "bad params"))?;
        let (to_socket, from_carrier) = mpsc::channel(QUEUE);
        let room = Arc::new(Semaphore::new(WINDOW));
        let task = tokio::spawn(carry(
            (id, port, may),
            from_carrier,
            Arc::clone(&room),
            self.events_tx.clone(),
        ));
        let held = Port {
            to_socket: Some(to_socket),
            room,
            held: 0,
            task,
        };
        self.open.insert(id, held);
        Ok(())
    }

    /// Bytes the device sent on `id`, for its socket; false when they cannot be taken.
    pub(super) fn bytes(&self, id: ChannelId, bytes: Vec<u8>) -> bool {
        self.open
            .get(&id)
            .and_then(|port| port.to_socket.as_ref())
            .is_some_and(|to| to.try_send(bytes).is_ok())
    }

    /// The device sends no more on `id`: its socket's writing ends once what came is written.
    pub(super) fn ended(&mut self, id: ChannelId) {
        if let Some(port) = self.open.get_mut(&id) {
            port.to_socket = None;
        }
    }

    /// The channel is gone: its socket with it.
    pub(super) fn closed(&mut self, id: ChannelId) {
        if let Some(port) = self.open.remove(&id) {
            port.task.abort();
        }
    }

    /// Whether any port is open.
    pub(super) fn any(&self) -> bool {
        !self.open.is_empty()
    }

    /// Whether `id` is a port of this stream.
    pub(super) fn holds(&self, id: ChannelId) -> bool {
        self.open.contains_key(&id)
    }

    /// The socket's bytes handed to the channel: they count against its window until sent.
    pub(super) fn handed(&mut self, id: ChannelId, bytes: usize) {
        if let Some(port) = self.open.get_mut(&id) {
            port.held += bytes;
        }
    }

    /// After a flush: what left each channel frees room to read its socket again.
    pub(super) fn sent(&mut self, pending: impl Fn(ChannelId) -> usize) {
        for (id, port) in &mut self.open {
            let now = pending(*id);
            port.room.add_permits(port.held.saturating_sub(now));
            port.held = now;
        }
    }
}

/// Whether `grant` lets its device open ports: it may run a shell here.
pub(super) fn may_open_ports(grant: &DeviceGrant) -> bool {
    localixd_core::access::allows(grant, Capability::TerminalsShell, None, None)
}

/// The port of `{"port": N}`, N from 1 to 65 535.
fn port_of(params: &[u8]) -> Option<u16> {
    let value: serde_json::Value = serde_json::from_slice(params).ok()?;
    u16::try_from(value.get("port")?.as_u64()?)
        .ok()
        .filter(|port| *port > 0)
}

/// One port's connection: dialled, then read and written until both ways end.
async fn carry(
    (id, port, may): (ChannelId, u16, May),
    from_carrier: mpsc::Receiver<Vec<u8>>,
    room: Arc<Semaphore>,
    events: mpsc::Sender<PortEvent>,
) {
    if !may.await {
        drop(
            events
                .send(PortEvent::Connected(id, Err(NOT_ALLOWED)))
                .await,
        );
        return;
    }
    // A server told to listen on `localhost` may stand on either of its addresses.
    let addresses = [
        SocketAddr::from((Ipv4Addr::LOCALHOST, port)),
        SocketAddr::from((Ipv6Addr::LOCALHOST, port)),
    ];
    let dialled = tokio::time::timeout(CONNECT_WITHIN, TcpStream::connect(&addresses[..])).await;
    let Ok(Ok(socket)) = dialled else {
        drop(events.send(PortEvent::Connected(id, Err(NOTHING))).await);
        return;
    };
    drop(socket.set_nodelay(true));
    if events.send(PortEvent::Connected(id, Ok(()))).await.is_err() {
        return;
    }
    let (reading, writing) = socket.into_split();
    tokio::join!(
        read(id, reading, &room, &events),
        write(id, writing, from_carrier, &events)
    );
    drop(events.send(PortEvent::Closed(id)).await);
}

/// The socket's bytes to the carrier, each chunk read only once the channel has room for it.
async fn read(
    id: ChannelId,
    mut reading: tokio::net::tcp::OwnedReadHalf,
    room: &Semaphore,
    events: &mpsc::Sender<PortEvent>,
) {
    let mut buffer = vec![0; CHUNK];
    loop {
        let Ok(permit) = room
            .acquire_many(u32::try_from(CHUNK).unwrap_or(u32::MAX))
            .await
        else {
            return;
        };
        let read = reading.read(&mut buffer).await.unwrap_or(0);
        permit.forget();
        room.add_permits(CHUNK - read);
        if read == 0 {
            // Told at once: a browser that keeps the connection for its next request would send
            // that request to nobody.
            drop(events.send(PortEvent::Ended(id)).await);
            return;
        }
        let chunk = buffer.get(..read).unwrap_or_default().to_vec();
        if events.send(PortEvent::Read(id, chunk)).await.is_err() {
            return;
        }
    }
}

/// The device's bytes to the socket; its writing ends when the device's sending does.
async fn write(
    id: ChannelId,
    mut writing: tokio::net::tcp::OwnedWriteHalf,
    mut from_carrier: mpsc::Receiver<Vec<u8>>,
    events: &mpsc::Sender<PortEvent>,
) {
    while let Some(bytes) = from_carrier.recv().await {
        if writing.write_all(&bytes).await.is_err() {
            return;
        }
        if events
            .send(PortEvent::Wrote(id, bytes.len()))
            .await
            .is_err()
        {
            return;
        }
    }
    drop(writing.shutdown().await);
}

impl super::Carrier {
    /// A device's channel to `service` other than `acp`: a port dialled, anything else refused.
    pub(super) fn open_service(&mut self, id: ChannelId, service: &str, params: &[u8]) {
        let refused = if service == "tcp" {
            let may = self.may();
            self.ports.open(id, params, may).err()
        } else {
            Some((404, "no such service"))
        };
        if let Some((code, reason)) = refused {
            let _refused = self.endpoint.reject(id, code, reason);
        }
    }

    /// Whether the device may open a port, asked of the keeper when a port's task starts: its
    /// grant as access's files say then, which may run a shell here.
    fn may(&self) -> May {
        let (keeper, device) = (self.keeper.clone(), self.device.clone());
        Box::pin(async move {
            let grant = ask(&keeper, |reply| Ask::Grant { device, reply }).await;
            grant.flatten().is_some_and(|grant| may_open_ports(&grant))
        })
    }

    /// Grants changed: whether the open ports may stay is asked as an open is, off the carrier.
    pub(super) fn check_ports(&self) {
        let (may, events) = (self.may(), self.ports.events_tx.clone());
        tokio::spawn(async move { drop(events.send(PortEvent::Granted(may.await)).await) });
    }

    /// The device may open ports no more: every one is closed, both its ends.
    pub(super) fn close_ports(&mut self) {
        let (code, reason) = NOT_ALLOWED;
        for id in self.ports.open.keys().copied().collect::<Vec<_>>() {
            // One still being dialled is not answered yet.
            if self.endpoint.reject(id, code, reason).is_err() {
                let _reset = self.endpoint.session().reset(id, code, reason);
            }
            self.ports.closed(id);
        }
    }

    /// What a port's task said.
    pub(super) fn port_event(&mut self, event: PortEvent) {
        match event {
            PortEvent::Connected(id, Ok(())) => {
                let class = (b"".as_slice(), localixd_channels::Class::Bulk);
                let stream = localixd_channels::Discipline::Stream;
                for early in self.endpoint.accept(id, class, stream).unwrap_or_default() {
                    if let localixd_channels::Delivered::Bytes { bytes, .. } = early {
                        self.port_bytes(id, bytes);
                    }
                }
            }
            PortEvent::Connected(id, Err((code, reason))) => {
                let _refused = self.endpoint.reject(id, code, reason);
                self.ports.closed(id);
            }
            PortEvent::Read(id, bytes) => {
                self.ports.handed(id, bytes.len());
                if self.endpoint.session().send(id, &bytes).is_err() {
                    self.ports.closed(id);
                }
            }
            PortEvent::Granted(true) => {}
            PortEvent::Granted(false) => self.close_ports(),
            PortEvent::Wrote(id, bytes) => self.endpoint.consumed(id, bytes),
            PortEvent::Ended(id) => {
                let _ended = self.endpoint.session().end(id);
            }
            PortEvent::Closed(id) => {
                let _ended = self.endpoint.session().end(id);
                self.ports.closed(id);
            }
        }
    }

    /// Bytes the device sent on port channel `id`, for its socket.
    pub(super) fn port_bytes(&mut self, id: ChannelId, bytes: Vec<u8>) {
        if !self.ports.bytes(id, bytes) {
            let _reset = self
                .endpoint
                .session()
                .reset(id, 500, "the port did not take it");
            self.ports.closed(id);
        }
    }

    /// After a flush: what left each port's channel lets its socket be read again.
    pub(super) fn ports_sent(&mut self) {
        let session = self.endpoint.session();
        self.ports.sent(|id| session.pending(id));
    }
}
