//! One end of a stream with its channels' disciplines applied (`docs/channels.md`,
//! "Disciplines"): a `messages` channel delivers whole messages and sends them framed, deflated
//! where its service allows; a `stream` channel delivers its bytes as they come. A `messages`
//! channel's bytes are granted back as credit as they are read (a message larger than the window
//! must be able to complete); its consumer holds its sender back by being slow to take, as the
//! caller reads no further record until it handed a message on. A `stream` channel's bytes are
//! granted back only when the caller says they were taken ([`Endpoint::consumed`]), so one slow
//! port or file holds back only itself. A channel whose messages cannot be read is reset `413`
//! or `400`; the stream goes on.

use std::collections::BTreeMap;

use crate::ChannelId;
use crate::error::{Protocol, Refused};
use crate::message::{self, Bad, Reader};
use crate::session::{Class, Event, Role, Session};

/// How a channel's bytes are read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Discipline {
    /// Whole messages.
    Messages {
        /// Whether its service sends large ones deflated.
        deflate: bool,
    },
    /// The service's own bytes.
    Stream,
}

/// What came in, with each `messages` channel's bytes made whole messages.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Delivered {
    /// The other side opened a channel to `service`: answer it with `accept` or `reject`.
    Opened {
        /// The channel.
        id: ChannelId,
        /// The service's name.
        service: String,
        /// A JSON object's bytes; empty for `{}`.
        params: Vec<u8>,
    },
    /// A channel this side opened is served.
    Accepted {
        /// The channel.
        id: ChannelId,
        /// The service's answer.
        params: Vec<u8>,
    },
    /// A channel is gone without being served, or both ways at once.
    Closed {
        /// The channel.
        id: ChannelId,
        /// What it means, by HTTP's codes.
        code: u16,
        /// Why, for a log.
        reason: String,
    },
    /// One whole message of a `messages` channel.
    Message {
        /// The channel.
        id: ChannelId,
        /// The message's body, inflated.
        body: Vec<u8>,
    },
    /// Bytes of a `stream` channel; say they were taken with `consumed(id, bytes.len())`.
    Bytes {
        /// The channel.
        id: ChannelId,
        /// The bytes.
        bytes: Vec<u8>,
    },
    /// The other side sends no more on the channel.
    Ended {
        /// The channel.
        id: ChannelId,
    },
    /// The other side opens nothing more.
    GoAway,
    /// A `PONG` came.
    Pong([u8; 8]),
}

/// One end of a stream.
#[derive(Debug)]
pub struct Endpoint {
    session: Session,
    disciplines: BTreeMap<ChannelId, (Discipline, Reader)>,
    /// Bytes of a channel the other side opened, come before it was answered: at most its first
    /// window, since its sender has no more credit.
    early: BTreeMap<ChannelId, Vec<u8>>,
}

impl Endpoint {
    /// An end of a new stream.
    #[must_use]
    pub fn new(role: Role) -> Self {
        Self {
            session: Session::new(role),
            disciplines: BTreeMap::new(),
            early: BTreeMap::new(),
        }
    }

    /// The channels underneath: credit, pending bytes, ends, resets, pings, the next record.
    pub const fn session(&mut self) -> &mut Session {
        &mut self.session
    }

    /// Opens a channel to `service`, read as `discipline`.
    ///
    /// # Errors
    /// As [`Session::open`].
    pub fn open(
        &mut self,
        (service, params): (&str, &[u8]),
        class: Class,
        discipline: Discipline,
    ) -> Result<ChannelId, Refused> {
        let id = self.session.open(service, params, class)?;
        self.disciplines.insert(id, (discipline, Reader::default()));
        Ok(id)
    }

    /// Serves channel `id`, read as `discipline`, answering `params`; what it sent before the
    /// answer (an ACP channel's first message, sent with its `OPEN`), delivered now.
    ///
    /// # Errors
    /// As [`Session::accept`].
    pub fn accept(
        &mut self,
        id: ChannelId,
        (params, class): (&[u8], Class),
        discipline: Discipline,
    ) -> Result<Vec<Delivered>, Refused> {
        self.session.accept(id, params, class)?;
        self.disciplines.insert(id, (discipline, Reader::default()));
        let mut out = Vec::new();
        if let Some(early) = self.early.remove(&id) {
            self.data(id, &early, &mut out);
        }
        Ok(out)
    }

    /// Refuses channel `id`; what it sent before the answer is dropped.
    ///
    /// # Errors
    /// As [`Session::reject`].
    pub fn reject(&mut self, id: ChannelId, code: u16, reason: &str) -> Result<(), Refused> {
        self.session.reject(id, code, reason)?;
        self.early.remove(&id);
        Ok(())
    }

    /// Sends `body` as one message of `messages` channel `id`.
    ///
    /// # Errors
    /// [`Refused::NoChannel`] for a channel gone or not of messages; [`Refused::TooLong`] for a
    /// body past a message's bound.
    pub fn send_message(&mut self, id: ChannelId, body: &[u8]) -> Result<(), Refused> {
        let Some((Discipline::Messages { deflate }, _)) = self.disciplines.get(&id) else {
            return Err(Refused::NoChannel);
        };
        let written = message::write(body, *deflate).map_err(|_bad| Refused::TooLong)?;
        self.session.send(id, &written)
    }

    /// The caller took `bytes` of `stream` channel `id`: they are granted back as credit.
    pub fn consumed(&mut self, id: ChannelId, bytes: usize) {
        self.session.consumed(id, bytes);
    }

    /// The events of one record's plaintext, with messages made whole.
    ///
    /// # Errors
    /// [`Protocol`]: the stream ends `4400 protocol`.
    pub fn receive(&mut self, plaintext: &[u8]) -> Result<Vec<Delivered>, Protocol> {
        let mut out = Vec::new();
        for event in self.session.receive(plaintext)? {
            self.deliver(event, &mut out);
        }
        Ok(out)
    }

    fn deliver(&mut self, event: Event, out: &mut Vec<Delivered>) {
        match event {
            Event::Opened {
                id,
                service,
                params,
            } => out.push(Delivered::Opened {
                id,
                service,
                params,
            }),
            Event::Accepted { id, params } => out.push(Delivered::Accepted { id, params }),
            Event::Rejected { id, code, reason } | Event::Reset { id, code, reason } => {
                self.disciplines.remove(&id);
                self.early.remove(&id);
                out.push(Delivered::Closed { id, code, reason });
            }
            Event::Data { id, bytes } => self.data(id, &bytes, out),
            Event::Ended { id } => out.push(Delivered::Ended { id }),
            Event::GoAway { .. } => out.push(Delivered::GoAway),
            Event::Pong(bytes) => out.push(Delivered::Pong(bytes)),
        }
    }

    fn data(&mut self, id: ChannelId, bytes: &[u8], out: &mut Vec<Delivered>) {
        let Some((discipline, reader)) = self.disciplines.get_mut(&id) else {
            // Before the channel is answered here: kept for its answer, within its first window.
            self.early.entry(id).or_default().extend_from_slice(bytes);
            return;
        };
        if *discipline == Discipline::Stream {
            out.push(Delivered::Bytes {
                id,
                bytes: bytes.to_vec(),
            });
            return;
        }
        match reader.take(bytes) {
            Ok(bodies) => {
                self.session.consumed(id, bytes.len());
                out.extend(
                    bodies
                        .into_iter()
                        .map(|body| Delivered::Message { id, body }),
                );
            }
            Err(bad) => self.unreadable(id, bad, out),
        }
    }

    fn unreadable(&mut self, id: ChannelId, bad: Bad, out: &mut Vec<Delivered>) {
        let code = match bad {
            Bad::TooLarge => 413,
            Bad::Flags | Bad::Inflate => 400,
        };
        let reason = bad.to_string();
        let _reset = self.session.reset(id, code, &reason);
        self.disciplines.remove(&id);
        self.early.remove(&id);
        out.push(Delivered::Closed { id, code, reason });
    }
}
