//! A record's plaintext read into events (`docs/channels.md`, "Frames", "A channel's life",
//! "Credit"): each frame held to the channel's state, and anything the document refuses ended
//! as a protocol error, after which the stream is closed and the session is not used again.

use crate::error::Protocol;
use crate::frame::Frame;
use crate::session::{Event, Role, Session};
use crate::{CHANNELS_MOST, ChannelId};

impl Session {
    /// The events of one record's plaintext, in order.
    ///
    /// # Errors
    /// [`Protocol`] when a frame breaks the protocol: the caller ends the stream
    /// `4400 protocol`.
    pub fn receive(&mut self, plaintext: &[u8]) -> Result<Vec<Event>, Protocol> {
        if plaintext.is_empty() {
            return Err(Protocol::Malformed("a record with no frame"));
        }
        let (mut events, mut rest) = (Vec::new(), plaintext);
        while !rest.is_empty() {
            let (frame, after) = Frame::read(rest)?;
            rest = after;
            if let Some(event) = self.take(frame)? {
                events.push(event);
            }
        }
        Ok(events)
    }

    fn take(&mut self, frame: Frame<'_>) -> Result<Option<Event>, Protocol> {
        match frame {
            Frame::Open {
                id,
                service,
                params,
            } => self.opened(id, service, params),
            Frame::GoAway { code, reason } => {
                self.their_goaway = true;
                Ok(Some(Event::GoAway {
                    code,
                    reason: reason.to_owned(),
                }))
            }
            Frame::Ping(bytes) => {
                let _queued = self.queue(&Frame::Pong(bytes));
                Ok(None)
            }
            Frame::Pong(bytes) => Ok(Some(Event::Pong(bytes))),
            other if !self.channels.contains_key(&other.id()) => self.gone(other.id()),
            Frame::Accept { id, params } => self.answered(id).map(|()| {
                Some(Event::Accepted {
                    id,
                    params: params.to_vec(),
                })
            }),
            Frame::Reject { id, code, reason } => {
                self.answered(id)?;
                self.channels.remove(&id);
                Ok(Some(Event::Rejected {
                    id,
                    code,
                    reason: reason.to_owned(),
                }))
            }
            Frame::Data { id, bytes } => self.data(id, bytes),
            Frame::Credit { id, bytes } => self.credited(id, bytes),
            Frame::End { id } => self.ended(id),
            Frame::Reset { id, code, reason } => {
                self.channels.remove(&id);
                Ok(Some(Event::Reset {
                    id,
                    code,
                    reason: reason.to_owned(),
                }))
            }
        }
    }

    /// An `OPEN` from the other side: a new id of its parity, above its last; answered `REJECT`
    /// at once when the stream is full or this side goes away.
    fn opened(
        &mut self,
        id: ChannelId,
        service: &str,
        params: &[u8],
    ) -> Result<Option<Event>, Protocol> {
        let theirs = match self.role {
            Role::Device => id.is_multiple_of(2),
            Role::Machine => !id.is_multiple_of(2),
        };
        if !theirs || id <= self.last_theirs {
            return Err(Protocol::BadId(id));
        }
        self.last_theirs = id;
        let refused = if self.going_away {
            Some((503, "going away"))
        } else if self.channels.len() >= CHANNELS_MOST {
            Some((429, "too many channels"))
        } else {
            None
        };
        if let Some((code, reason)) = refused {
            let _queued = self.queue(&Frame::Reject { id, code, reason });
            return Ok(None);
        }
        self.channels
            .insert(id, crate::session::Channel::opened_by_them());
        Ok(Some(Event::Opened {
            id,
            service: service.to_owned(),
            params: params.to_vec(),
        }))
    }

    /// A frame for an id not open: ignored when the id was opened before (a channel closed while
    /// the frame was on its way), refused when it never was.
    fn gone(&self, id: ChannelId) -> Result<Option<Event>, Protocol> {
        let mine = match self.role {
            Role::Device => !id.is_multiple_of(2),
            Role::Machine => id.is_multiple_of(2),
        };
        let was_open = if mine {
            id < self.next_mine
        } else {
            id <= self.last_theirs
        };
        if was_open {
            Ok(None)
        } else {
            Err(Protocol::Unknown(id))
        }
    }

    /// An answer to a channel this side opened and was not answered yet.
    fn answered(&mut self, id: ChannelId) -> Result<(), Protocol> {
        match self.channels.get_mut(&id) {
            Some(channel) if channel.mine && !channel.answered => {
                channel.answered = true;
                Ok(())
            }
            Some(_) | None => Err(Protocol::BadAnswer(id)),
        }
    }

    fn data(&mut self, id: ChannelId, bytes: &[u8]) -> Result<Option<Event>, Protocol> {
        let channel = self.channels.get_mut(&id).ok_or(Protocol::Unknown(id))?;
        if channel.recv.ended {
            return Err(Protocol::AfterEnd(id));
        }
        let length = u64::try_from(bytes.len()).unwrap_or(u64::MAX);
        channel.recv.window = channel
            .recv
            .window
            .checked_sub(length)
            .ok_or(Protocol::PastCredit(id))?;
        Ok(Some(Event::Data {
            id,
            bytes: bytes.to_vec(),
        }))
    }

    fn credited(&mut self, id: ChannelId, bytes: u32) -> Result<Option<Event>, Protocol> {
        let channel = self.channels.get_mut(&id).ok_or(Protocol::Unknown(id))?;
        channel.send.credit = channel
            .send
            .credit
            .checked_add(u64::from(bytes))
            .filter(|credit| *credit <= u64::from(u32::MAX) * 2)
            .ok_or(Protocol::CreditOverflow(id))?;
        Ok(None)
    }

    fn ended(&mut self, id: ChannelId) -> Result<Option<Event>, Protocol> {
        let channel = self.channels.get_mut(&id).ok_or(Protocol::Unknown(id))?;
        if channel.recv.ended {
            return Err(Protocol::AfterEnd(id));
        }
        channel.recv.ended = true;
        if channel.closed() {
            self.channels.remove(&id);
        }
        Ok(Some(Event::Ended { id }))
    }
}
