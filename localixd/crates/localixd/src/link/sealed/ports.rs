//! A served stream's `tcp` and `screen` channels (`docs/channels.md`, "Ports", "Screens"): each a
//! connection to a port on this machine's loopback, a preview of a site the person is building
//! seen on another device, or the live screen of a device this machine runs ([`super::dial`]). A
//! device may open one when it may run a shell here, as access's files say at the open (S1): from
//! that shell it could reach either anyway, so the channel gives it nothing more. Once it may not, by the files as they are when grants change, its open ports
//! close, `RESET 403`. The channel is answered once that is known and the port answers: `ACCEPT`,
//! `REJECT 403` for a device that may not, `REJECT 502` when nothing listens. Bytes pass both ways
//! with the channel's credit: what the device sent is granted back once written to the socket, and
//! the socket is read only while the channel holds less than its window unsent, so a slow device
//! holds back only its own port.

use std::collections::BTreeMap;
use std::sync::Arc;

use localixd_channels::ChannelId;
use tokio::io::{AsyncRead, AsyncReadExt as _, AsyncWrite, AsyncWriteExt as _};
use tokio::sync::{Semaphore, mpsc};
use tokio::task::JoinHandle;

use localixd_contracts::access::{Capability, DeviceGrant};

use super::dial::{Reached, Way};
use super::grant::GrantNow;
use super::streams::{Refusal, Room, Tell};

/// The most read from a socket at once: one channel frame's data.
const CHUNK: usize = 16_384;
/// A device that may not run a shell here.
const NOT_ALLOWED: Refusal = (403, "not allowed");
/// How many writes wait for their socket.
const QUEUE: usize = 64;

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
    /// The program ended before it gave anything, and its words for why.
    Broken(ChannelId, String),
}

struct Port {
    to_socket: Option<mpsc::Sender<Vec<u8>>>,
    room: Room,
    task: JoinHandle<()>,
}

/// The stream's open ports.
pub(super) struct Ports {
    open: BTreeMap<ChannelId, Port>,
    tell: Tell,
}

impl Ports {
    /// No port open; what their tasks say goes to `tell`.
    pub(super) const fn new(tell: Tell) -> Self {
        Self {
            open: BTreeMap::new(),
            tell,
        }
    }

    /// The device opened channel `id` to what is at `way`: dialled once its grant lets it.
    pub(super) fn open(&mut self, id: ChannelId, way: Way, grant: GrantNow) {
        let (to_socket, from_carrier) = mpsc::channel(QUEUE);
        let room = Room::new();
        let task = tokio::spawn(carry(
            (id, way, grant),
            from_carrier,
            room.free(),
            self.tell.clone(),
        ));
        let held = Port {
            to_socket: Some(to_socket),
            room,
            task,
        };
        self.open.insert(id, held);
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
            port.room.handed(bytes);
        }
    }

    /// After a flush: what left each channel frees room to read its socket again.
    pub(super) fn sent(&mut self, pending: impl Fn(ChannelId) -> usize) {
        for (id, port) in &mut self.open {
            port.room.sent(pending(*id));
        }
    }
}

/// Whether `grant` lets its device open ports: it may run a shell here.
pub(super) fn may_open_ports(grant: &DeviceGrant) -> bool {
    localixd_core::access::allows(grant, Capability::TerminalsShell, None, None)
}

/// One channel's way: reached, then read and written until both ways end. A device's screen ends
/// with its program, which says why when it showed nothing.
async fn carry(
    (id, way, grant): (ChannelId, Way, GrantNow),
    from_carrier: mpsc::Receiver<Vec<u8>>,
    room: Arc<Semaphore>,
    tell: Tell,
) {
    let dialled = if (grant.await).is_some_and(|grant| may_open_ports(&grant)) {
        way.dial().await
    } else {
        Err(NOT_ALLOWED)
    };
    let Reached {
        reading,
        writing,
        life,
    } = match dialled {
        Ok(reached) => reached,
        Err(refusal) => {
            tell.say(PortEvent::Connected(id, Err(refusal))).await;
            return;
        }
    };
    if !tell.say(PortEvent::Connected(id, Ok(()))).await {
        return;
    }
    let reads = read(id, reading, &room, &tell);
    let writes = write(id, writing, from_carrier, &tell);
    let ended = if let Some(life) = life {
        let writes = async {
            writes.await;
            std::future::pending::<()>().await;
        };
        let screen = async { (reads.await, life.run(std::future::pending()).await.ok()) };
        tokio::select! {
            (bytes, finished) = screen => if bytes == 0 {
                PortEvent::Broken(id, crate::twin::why_ended(finished.as_ref()))
            } else {
                PortEvent::Closed(id)
            },
            () = writes => PortEvent::Closed(id),
        }
    } else {
        let reads = async {
            reads.await;
            // Told at once: a browser that keeps the connection for its next request would send
            // that request to nobody.
            tell.say(PortEvent::Ended(id)).await;
        };
        tokio::join!(reads, writes);
        PortEvent::Closed(id)
    };
    tell.say(ended).await;
}

/// The bytes of what was reached to the carrier, each chunk read only once the channel has room
/// for it; how many there were.
async fn read(
    id: ChannelId,
    mut reading: impl AsyncRead + Unpin,
    room: &Semaphore,
    tell: &Tell,
) -> u64 {
    let mut buffer = vec![0; CHUNK];
    let mut all = 0_u64;
    loop {
        let Ok(permit) = room
            .acquire_many(u32::try_from(CHUNK).unwrap_or(u32::MAX))
            .await
        else {
            return all;
        };
        let read = reading.read(&mut buffer).await.unwrap_or(0);
        permit.forget();
        room.add_permits(CHUNK - read);
        if read == 0 {
            return all;
        }
        all = all.saturating_add(u64::try_from(read).unwrap_or(u64::MAX));
        let chunk = buffer.get(..read).unwrap_or_default().to_vec();
        if !tell.say(PortEvent::Read(id, chunk)).await {
            return all;
        }
    }
}

/// The device's bytes to what was reached; its writing ends when the device's sending does.
async fn write(
    id: ChannelId,
    mut writing: impl AsyncWrite + Unpin,
    mut from_carrier: mpsc::Receiver<Vec<u8>>,
    tell: &Tell,
) {
    while let Some(bytes) = from_carrier.recv().await {
        if writing.write_all(&bytes).await.is_err() {
            return;
        }
        if !tell.say(PortEvent::Wrote(id, bytes.len())).await {
            return;
        }
    }
    drop(writing.shutdown().await);
}

impl super::Carrier {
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
            PortEvent::Wrote(id, bytes) => self.endpoint.consumed(id, bytes),
            PortEvent::Ended(id) => {
                let _ended = self.endpoint.session().end(id);
            }
            PortEvent::Closed(id) => {
                let _ended = self.endpoint.session().end(id);
                self.ports.closed(id);
            }
            PortEvent::Broken(id, why) => {
                let _reset = self.endpoint.session().reset(id, 502, &why);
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
}
