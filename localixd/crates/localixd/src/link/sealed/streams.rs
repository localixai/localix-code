//! The byte streams of a served stream (`docs/channels.md`, "Services"): the device's channels to
//! this machine's ports and its devices' screens ([`super::ports`]) and to its files ([`super::files`]), each with a task of
//! its own that reads its source and tells the carrier on one bounded queue. A source is read only
//! while its channel has [`Room`], so a device that takes slowly, or nothing, holds back that
//! source alone (S6); and as grants change, what is open is held to the device's as it is now (S1).

use std::sync::Arc;

use localixd_channels::ChannelId;
use localixd_contracts::access::DeviceGrant;
use tokio::sync::{Semaphore, mpsc};

use super::Carrier;
use super::dial::Way;
use super::files::FileEvent;
use super::ports::{PortEvent, may_open_ports};

/// How many events wait for the carrier before their sender waits.
const QUEUE: usize = 64;

/// Why a channel is refused or ended: its code and reason.
pub(super) type Refusal = (u16, &'static str);

/// What a byte stream's task tells the carrier.
pub(super) enum StreamEvent {
    /// Of a port.
    Port(PortEvent),
    /// Of a file.
    File(FileEvent),
    /// The device's grant, read again since grants changed; none once it is let in no more.
    Granted(Option<DeviceGrant>),
}

impl From<PortEvent> for StreamEvent {
    fn from(event: PortEvent) -> Self {
        Self::Port(event)
    }
}

impl From<FileEvent> for StreamEvent {
    fn from(event: FileEvent) -> Self {
        Self::File(event)
    }
}

/// Where the tasks tell the carrier.
#[derive(Clone)]
pub(super) struct Tell(mpsc::Sender<StreamEvent>);

impl Tell {
    /// Says `event`, once there is a place in the queue; false when the carrier is gone.
    pub(super) async fn say(&self, event: impl Into<StreamEvent>) -> bool {
        self.0.send(event.into()).await.is_ok()
    }
}

/// The queue the tasks tell the carrier on.
pub(super) fn queue() -> (Tell, mpsc::Receiver<StreamEvent>) {
    let (tell, told) = mpsc::channel(QUEUE);
    (Tell(tell), told)
}

/// How much of a source may wait unsent on its channel: the window every channel starts with
/// (`docs/channels.md`, "Credit").
const WINDOW: usize = localixd_channels::INITIAL_WINDOW as usize;

/// One channel's room.
pub(super) struct Room {
    free: Arc<Semaphore>,
    /// Bytes handed to the channel and not sent yet, as of the last flush.
    held: usize,
}

impl Room {
    /// All of it free.
    pub(super) fn new() -> Self {
        Self {
            free: Arc::new(Semaphore::new(WINDOW)),
            held: 0,
        }
    }

    /// What the source takes its room from before it is read: a permit is a byte.
    pub(super) fn free(&self) -> Arc<Semaphore> {
        Arc::clone(&self.free)
    }

    /// `bytes` of the source were handed to the channel: they take their room until sent.
    pub(super) const fn handed(&mut self, bytes: usize) {
        self.held += bytes;
    }

    /// After a flush, `pending` bytes still wait: what left frees its room.
    pub(super) fn sent(&mut self, pending: usize) {
        self.free.add_permits(self.held.saturating_sub(pending));
        self.held = pending;
    }
}

impl Carrier {
    /// A device's channel to `service` other than `acp`: a port or a screen dialled, a file looked for,
    /// anything else refused.
    pub(super) fn open_service(&mut self, id: ChannelId, service: &str, params: &[u8]) {
        let opened = match service {
            "tcp" => Way::port(params).map(|way| self.open_port(id, way)),
            "screen" => Way::screen(params, &self.twin).map(|way| self.open_port(id, way)),
            "files" => self.open_file(id, params),
            _ => Err((404, "no such service")),
        };
        if let Err((code, reason)) = opened {
            let _refused = self.endpoint.reject(id, code, reason);
        }
    }

    fn open_port(&mut self, id: ChannelId, way: Way) {
        let grant = self.grant_now();
        self.ports.open(id, way, grant);
    }

    /// What a byte stream's task said.
    pub(super) fn stream_event(&mut self, event: StreamEvent) {
        match event {
            StreamEvent::Port(event) => self.port_event(event),
            StreamEvent::File(event) => self.file_event(event),
            StreamEvent::Granted(grant) => self.narrowed(grant.as_ref()),
        }
    }

    /// Whether any byte stream is open.
    pub(super) fn any_stream(&self) -> bool {
        self.ports.any() || self.files.any()
    }

    /// After a flush: what left each byte stream's channel lets its source be read again.
    pub(super) fn streams_sent(&mut self) {
        let session = self.endpoint.session();
        self.ports.sent(|id| session.pending(id));
        self.files.sent(|id| session.pending(id));
    }

    /// Grants changed: what is open is held to the device's as it is now, read as an open reads it,
    /// off the carrier.
    pub(super) fn regrant(&self) {
        let (grant, tell) = (self.grant_now(), self.streams.0.clone());
        tokio::spawn(async move { tell.say(StreamEvent::Granted(grant.await)).await });
    }

    /// The device's grant is `grant` now: what it does not allow is closed.
    pub(super) fn narrowed(&mut self, grant: Option<&DeviceGrant>) {
        if !grant.is_some_and(may_open_ports) {
            self.close_ports();
        }
        self.narrow_files(grant);
    }
}
