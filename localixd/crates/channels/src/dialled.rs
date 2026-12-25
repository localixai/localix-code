//! The `acp` channel a device opens (`docs/channels.md`, "The handshake", "Services"): its `OPEN`
//! and first message are message 1's payload of an `IK` handshake, the machine's `ACCEPT` is
//! message 2's, and then each line the device's client writes is one message of the channel and
//! each message of it one line back. A machine sends its terminals' frames on a `terminals`
//! channel of its own, so they never wait behind a long answer: it is accepted at once, and its
//! messages are lines of the same client. Sans-IO: the caller carries the handshake and records.

use crate::ChannelId;
use crate::endpoint::{Delivered, Discipline, Endpoint};
use crate::error::{Protocol, Refused};
use crate::message::MESSAGE_MOST;
use crate::session::{Class, Role};

/// The discipline of an `acp` channel: one JSON-RPC message each, large ones deflated.
pub const ACP: Discipline = Discipline::Messages { deflate: true };

/// Why the machine's answer did not accept the channel.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum Unanswered {
    /// The machine refused the channel, with its code and reason.
    #[error("the machine refused the channel ({code} {reason})")]
    Refused {
        /// What it means, by HTTP's codes.
        code: u16,
        /// Why, for a log.
        reason: String,
    },
    /// The answer is no record of channels: a machine of the version before them.
    #[error("the machine speaks the version before channels: update localixd on it")]
    Outdated,
    /// The answer breaks the protocol.
    #[error("the machine's answer breaks the protocol: {0}")]
    Broken(Protocol),
}

/// What a record brought the device.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Heard {
    /// One message of the `acp` or `terminals` channel: a line for the client.
    Line(Vec<u8>),
    /// The machine ended the `acp` channel: the client's connection ends.
    Ended,
    /// A byte stream the device opened is served, with the service's answer.
    Accepted(ChannelId, Vec<u8>),
    /// Bytes of a byte stream; say when they are taken with [`Dialled::taken`].
    Bytes(ChannelId, Vec<u8>),
    /// The machine sends no more on a byte stream.
    Done(ChannelId),
    /// A byte stream is gone, refused or reset, with its code and reason.
    Closed(ChannelId, u16, String),
    /// The machine answered a [`Dialled::ping`].
    Pong,
}

/// A device's `acp` channel to a machine.
#[derive(Debug)]
pub struct Dialled {
    endpoint: Endpoint,
    acp: ChannelId,
    /// The machine's `terminals` channel, once it opened one.
    terminals: Option<ChannelId>,
}

impl Dialled {
    /// Opens the channel with `params` (where the device's trust log stands, between machines;
    /// none for a browser) and `first`, the client's `initialize`: the dialled channel and message
    /// 1's payload.
    ///
    /// # Errors
    /// [`Refused`] for params or a message past a frame's or a message's bound.
    pub fn open(params: &[u8], first: &[u8]) -> Result<(Self, Vec<u8>), Refused> {
        Self::open_taking((params, first), MESSAGE_MOST)
    }

    /// As [`Dialled::open`], for a device that takes messages of at most `most` bytes, inflated:
    /// one that serves many accounts gives no single machine more. A larger one ends the channel.
    ///
    /// # Errors
    /// As [`Dialled::open`].
    pub fn open_taking(
        (params, first): (&[u8], &[u8]),
        most: usize,
    ) -> Result<(Self, Vec<u8>), Refused> {
        let mut endpoint = Endpoint::taking(Role::Device, most);
        let acp = endpoint.open(("acp", params), Class::Interactive, ACP)?;
        endpoint.send_message(acp, first)?;
        let payload = endpoint.session().next_record().unwrap_or_default();
        let dialled = Self {
            endpoint,
            acp,
            terminals: None,
        };
        Ok((dialled, payload))
    }

    /// Reads message 2's payload: the machine's params once it accepted the channel.
    ///
    /// # Errors
    /// [`Unanswered`] when it refused, spoke the version before channels or broke the protocol.
    pub fn answered(&mut self, payload: &[u8]) -> Result<Vec<u8>, Unanswered> {
        if payload.is_empty() || payload.first() == Some(&b'{') {
            return Err(Unanswered::Outdated);
        }
        let delivered = self.endpoint.receive(payload).map_err(Unanswered::Broken)?;
        match delivered.into_iter().next() {
            Some(Delivered::Accepted { id, params }) if id == self.acp => Ok(params),
            Some(Delivered::Closed { code, reason, .. }) => {
                Err(Unanswered::Refused { code, reason })
            }
            Some(_) | None => Err(Unanswered::Broken(Protocol::BadAnswer(self.acp))),
        }
    }

    /// Sends one line of the client's as a message.
    ///
    /// # Errors
    /// [`Refused`] when the channel is gone or the line is past a message's bound.
    pub fn send(&mut self, line: &[u8]) -> Result<(), Refused> {
        self.endpoint.send_message(self.acp, line)
    }

    /// Opens a byte stream to `service` (a port: `tcp`, `{"port": N}`), answered later by
    /// [`Heard::Accepted`] or [`Heard::Closed`].
    ///
    /// # Errors
    /// As [`crate::Session::open`].
    pub fn open_stream(&mut self, service: &str, params: &[u8]) -> Result<ChannelId, Refused> {
        self.endpoint
            .open((service, params), Class::Bulk, Discipline::Stream)
    }

    /// Sends `bytes` on byte stream `id`.
    ///
    /// # Errors
    /// [`Refused::NoChannel`] when it is gone or its sending ended.
    pub fn send_bytes(&mut self, id: ChannelId, bytes: &[u8]) -> Result<(), Refused> {
        self.endpoint.session().send(id, bytes)
    }

    /// Ends this side's sending on byte stream `id`.
    ///
    /// # Errors
    /// [`Refused::NoChannel`] when it is gone or its sending ended already.
    pub fn end_stream(&mut self, id: ChannelId) -> Result<(), Refused> {
        self.endpoint.session().end(id)
    }

    /// The device took `bytes` of byte stream `id`: they are granted back.
    pub fn taken(&mut self, id: ChannelId, bytes: usize) {
        self.endpoint.consumed(id, bytes);
    }

    /// Lets the machine send `bytes` more of byte stream `id` than are taken.
    pub fn grant(&mut self, id: ChannelId, bytes: u32) {
        self.endpoint.session().widen(id, bytes);
    }

    /// Lets the machine send `bytes` more of its answers at once.
    pub fn widen(&mut self, bytes: u32) {
        self.endpoint.session().widen(self.acp, bytes);
    }

    /// And so many fewer again: as many of those taken next are not granted back.
    pub fn narrow(&mut self, bytes: u32) {
        self.endpoint.session().narrow(self.acp, bytes);
    }

    /// Asks the machine for a [`Heard::Pong`], which waits behind nothing.
    pub fn ping(&mut self) {
        self.endpoint.session().ping([0; 8]);
    }

    /// Lets byte stream `id` go at once, both ways.
    ///
    /// # Errors
    /// [`Refused::NoChannel`] when it is gone.
    pub fn drop_stream(&mut self, id: ChannelId) -> Result<(), Refused> {
        self.endpoint.session().reset(id, 0, "")
    }

    /// The next record's body to seal and send; none when nothing waits.
    pub fn next_record(&mut self) -> Option<Vec<u8>> {
        self.endpoint.session().next_record()
    }

    /// What one record's body brought the client: the `acp` channel's messages and the
    /// `terminals` channel's, in the order they came.
    ///
    /// # Errors
    /// [`Protocol`]: the stream ends.
    pub fn receive(&mut self, body: &[u8]) -> Result<Vec<Heard>, Protocol> {
        let mut heard = Vec::new();
        for delivered in self.endpoint.receive(body)? {
            match delivered {
                Delivered::Opened { id, service, .. } => heard.extend(self.opened(id, &service)),
                Delivered::Message { id, body } if self.carries(id) => {
                    heard.push(Heard::Line(body));
                }
                Delivered::Ended { id } | Delivered::Closed { id, .. } if id == self.acp => {
                    heard.push(Heard::Ended);
                }
                Delivered::Accepted { id, params } if id != self.acp => {
                    heard.push(Heard::Accepted(id, params));
                }
                Delivered::Bytes { id, bytes } => heard.push(Heard::Bytes(id, bytes)),
                Delivered::Ended { id } => heard.push(Heard::Done(id)),
                Delivered::Closed { id, code, reason } => {
                    heard.push(Heard::Closed(id, code, reason));
                }
                Delivered::Pong(_) => heard.push(Heard::Pong),
                Delivered::Accepted { .. } | Delivered::Message { .. } | Delivered::GoAway => {}
            }
        }
        Ok(heard)
    }

    /// A channel the machine opened: its `terminals` channel is accepted, anything else refused.
    fn opened(&mut self, id: ChannelId, service: &str) -> Vec<Heard> {
        if service != "terminals" || self.terminals.is_some() {
            let _refused = self.endpoint.reject(id, 404, "no such service");
            return Vec::new();
        }
        self.terminals = Some(id);
        match self.endpoint.accept(id, (b"", Class::Interactive), ACP) {
            Ok(early) => early
                .into_iter()
                .filter_map(Delivered::into_message)
                .map(Heard::Line)
                .collect(),
            Err(_refused) => Vec::new(),
        }
    }

    fn carries(&self, id: ChannelId) -> bool {
        id == self.acp || Some(id) == self.terminals
    }
}
