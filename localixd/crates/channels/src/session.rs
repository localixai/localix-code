//! One stream's channels (`docs/channels.md`, "A channel's life", "Credit"): which are open, each
//! direction's state and credit, and the calls the caller makes on them. What comes in is read by
//! `receive.rs`; what goes out next is chosen by `schedule.rs`. Every call either changes the
//! state and queues its frame, or is refused and changes nothing.

use std::collections::{BTreeMap, VecDeque};

use crate::error::Refused;
use crate::frame::Frame;
use crate::{CHANNELS_MOST, ChannelId, INITIAL_WINDOW};

/// Which end of the stream this session is: the device opens odd ids, the machine even ones.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    /// The end that dialled: a browser, a phone, another machine.
    Device,
    /// The machine that serves.
    Machine,
}

impl Role {
    /// Whether channel `id` is one this end opens.
    pub(crate) const fn opens(self, id: ChannelId) -> bool {
        match self {
            Self::Device => !id.is_multiple_of(2),
            Self::Machine => id.is_multiple_of(2),
        }
    }
}

/// A service's class: an interactive channel's data goes before any bulk one's (`Order`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Class {
    /// ACP, a terminal: what a person waits on key by key.
    Interactive,
    /// A port's connection, a file's bytes.
    Bulk,
}

/// What came in, for the caller to act on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    /// The other side opened a channel to `service`: answer it with `accept` or `reject`.
    Opened {
        /// The channel.
        id: ChannelId,
        /// The service's name.
        service: String,
        /// A JSON object's bytes; empty for `{}`.
        params: Vec<u8>,
    },
    /// A channel this side opened is served, with the service's answer.
    Accepted {
        /// The channel.
        id: ChannelId,
        /// A JSON object's bytes; empty for `{}`.
        params: Vec<u8>,
    },
    /// A channel this side opened is not served; it is gone.
    Rejected {
        /// The channel.
        id: ChannelId,
        /// What it means, by HTTP's codes (`docs/channels.md`, "Codes").
        code: u16,
        /// Why, for a log.
        reason: String,
    },
    /// Bytes of a channel's stream; say when they are taken with `consumed`.
    Data {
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
    /// The channel is gone both ways.
    Reset {
        /// The channel.
        id: ChannelId,
        /// What it means, by HTTP's codes (`docs/channels.md`, "Codes").
        code: u16,
        /// Why, for a log.
        reason: String,
    },
    /// The other side opens nothing more.
    GoAway {
        /// What it means, by HTTP's codes (`docs/channels.md`, "Codes").
        code: u16,
        /// Why, for a log.
        reason: String,
    },
    /// A `PONG` came with these bytes.
    Pong([u8; 8]),
}

/// One direction this side sends on.
#[derive(Debug)]
pub(crate) struct Sending {
    /// Bytes given and not sent yet.
    pub(crate) pending: VecDeque<u8>,
    /// How many more bytes the other side takes.
    pub(crate) credit: u64,
    /// `END` asked: sent once `pending` is out.
    pub(crate) ending: bool,
    /// `END` sent.
    pub(crate) ended: bool,
}

/// One direction this side receives on.
#[derive(Debug)]
pub(crate) struct Receiving {
    /// How many more bytes the other side may send.
    pub(crate) window: u64,
    /// Bytes taken by the service and not granted back yet.
    pub(crate) taken: u64,
    /// How many of those taken next are not granted back: the window was narrowed.
    pub(crate) owed: u64,
    /// `END` came.
    pub(crate) ended: bool,
}

/// One open channel.
#[derive(Debug)]
pub(crate) struct Channel {
    pub(crate) mine: bool,
    pub(crate) answered: bool,
    pub(crate) class: Class,
    pub(crate) send: Sending,
    pub(crate) recv: Receiving,
}

impl Channel {
    /// A channel the other side opened, its class the service's once it is accepted.
    pub(crate) fn opened_by_them() -> Self {
        Self::new(false, Class::Bulk)
    }

    fn new(mine: bool, class: Class) -> Self {
        Self {
            mine,
            answered: false,
            class,
            send: Sending {
                pending: VecDeque::new(),
                credit: u64::from(INITIAL_WINDOW),
                ending: false,
                ended: false,
            },
            recv: Receiving {
                window: u64::from(INITIAL_WINDOW),
                taken: 0,
                owed: 0,
                ended: false,
            },
        }
    }

    /// Both directions ended: the channel is gone.
    pub(crate) const fn closed(&self) -> bool {
        self.send.ended && self.recv.ended
    }
}

/// One stream's channels.
#[derive(Debug)]
pub struct Session {
    pub(crate) role: Role,
    pub(crate) channels: BTreeMap<ChannelId, Channel>,
    /// The id this side opens next.
    pub(crate) next_mine: ChannelId,
    /// The last id the other side opened.
    pub(crate) last_theirs: ChannelId,
    /// The other side said it goes away.
    pub(crate) their_goaway: bool,
    /// This side said it goes away.
    pub(crate) going_away: bool,
    /// Control frames waiting to go, written.
    pub(crate) control: VecDeque<Vec<u8>>,
    /// Where each class's turn stands: the last channel it sent data for.
    pub(crate) turn: [ChannelId; 2],
}

impl Session {
    /// A session for this side of a new stream.
    #[must_use]
    pub fn new(role: Role) -> Self {
        Self {
            role,
            channels: BTreeMap::new(),
            next_mine: match role {
                Role::Device => 1,
                Role::Machine => 2,
            },
            last_theirs: 0,
            their_goaway: false,
            going_away: false,
            control: VecDeque::new(),
            turn: [0, 0],
        }
    }

    /// Opens a channel to `service` with its `params` (a JSON object's bytes, or none for `{}`).
    ///
    /// # Errors
    /// [`Refused`] when the other side goes away, the stream holds its most channels, no id is
    /// left, or the name or params are past a frame.
    pub fn open(
        &mut self,
        service: &str,
        params: &[u8],
        class: Class,
    ) -> Result<ChannelId, Refused> {
        if self.their_goaway {
            return Err(Refused::GoingAway);
        }
        if self.channels.len() >= CHANNELS_MOST {
            return Err(Refused::TooMany);
        }
        let id = self.next_mine;
        let next = id.checked_add(2).ok_or(Refused::NoId)?;
        self.queue(&Frame::Open {
            id,
            service,
            params,
        })?;
        self.next_mine = next;
        self.channels.insert(id, Channel::new(true, class));
        Ok(id)
    }

    /// Serves channel `id` the other side opened, as a channel of `class`, answering `params`.
    ///
    /// # Errors
    /// [`Refused::NoChannel`] when no such channel waits for its answer.
    pub fn accept(&mut self, id: ChannelId, params: &[u8], class: Class) -> Result<(), Refused> {
        self.unanswered(id)?;
        self.queue(&Frame::Accept { id, params })?;
        if let Some(channel) = self.channels.get_mut(&id) {
            channel.answered = true;
            channel.class = class;
        }
        Ok(())
    }

    /// Refuses channel `id` the other side opened; it is gone.
    ///
    /// # Errors
    /// [`Refused::NoChannel`] when no such channel waits for its answer.
    pub fn reject(&mut self, id: ChannelId, code: u16, reason: &str) -> Result<(), Refused> {
        self.unanswered(id)?;
        self.queue(&Frame::Reject { id, code, reason })?;
        self.channels.remove(&id);
        Ok(())
    }

    /// Holds channel `id`, which the other side opened and nothing was sent on yet, to the first
    /// window its opener asked for: `window` bytes before its first `CREDIT`, never more than every
    /// channel starts with. What it granted meanwhile stands beside it.
    pub fn start_within(&mut self, id: ChannelId, window: u32) {
        if let Some(channel) = self.channels.get_mut(&id) {
            let kept = INITIAL_WINDOW.saturating_sub(window);
            channel.send.credit = channel.send.credit.saturating_sub(u64::from(kept));
        }
    }

    /// Gives `bytes` to send on channel `id`, after what it was given before.
    ///
    /// # Errors
    /// [`Refused::NoChannel`] when the channel is gone or its sending ended.
    pub fn send(&mut self, id: ChannelId, bytes: &[u8]) -> Result<(), Refused> {
        let channel = self.channels.get_mut(&id).ok_or(Refused::NoChannel)?;
        if channel.send.ending {
            return Err(Refused::NoChannel);
        }
        channel.send.pending.extend(bytes);
        Ok(())
    }

    /// Ends this side's sending on channel `id` once what it was given is out.
    ///
    /// # Errors
    /// [`Refused::NoChannel`] when the channel is gone or its sending ended already.
    pub fn end(&mut self, id: ChannelId) -> Result<(), Refused> {
        let channel = self.channels.get_mut(&id).ok_or(Refused::NoChannel)?;
        if channel.send.ending {
            return Err(Refused::NoChannel);
        }
        channel.send.ending = true;
        Ok(())
    }

    /// Ends channel `id` both ways at once; what waited to be sent on it is dropped.
    ///
    /// # Errors
    /// [`Refused::NoChannel`] when the channel is gone.
    pub fn reset(&mut self, id: ChannelId, code: u16, reason: &str) -> Result<(), Refused> {
        if !self.channels.contains_key(&id) {
            return Err(Refused::NoChannel);
        }
        self.queue(&Frame::Reset { id, code, reason })?;
        self.channels.remove(&id);
        Ok(())
    }

    /// The service took `bytes` of channel `id`'s data: they are granted back as credit once a
    /// quarter of the window is taken, so a channel holds at most its window at this side.
    pub fn consumed(&mut self, id: ChannelId, bytes: usize) {
        let Some(channel) = self.channels.get_mut(&id) else {
            return;
        };
        if channel.recv.ended {
            return;
        }
        let bytes = u64::try_from(bytes).unwrap_or(u64::MAX);
        let kept = bytes.min(channel.recv.owed);
        channel.recv.owed -= kept;
        channel.recv.taken = channel.recv.taken.saturating_add(bytes - kept);
        let grant = u32::try_from(channel.recv.taken).unwrap_or(u32::MAX);
        if grant >= INITIAL_WINDOW / 4 {
            channel.recv.taken -= u64::from(grant);
            self.grant(id, grant);
        }
    }

    /// Lets the other side send `bytes` more on channel `id` than are taken here: its window is
    /// wider by as much from now on, and this side may hold as much.
    pub fn widen(&mut self, id: ChannelId, bytes: u32) {
        let Some(channel) = self.channels.get_mut(&id) else {
            return;
        };
        let owed = u32::try_from(channel.recv.owed).unwrap_or(u32::MAX);
        let kept = bytes.min(owed);
        channel.recv.owed -= u64::from(kept);
        if !channel.recv.ended && bytes > kept {
            self.grant(id, bytes - kept);
        }
    }

    /// Narrows channel `id`'s window by `bytes` again: as many of those taken next are not
    /// granted back, since what was granted cannot be asked for.
    pub fn narrow(&mut self, id: ChannelId, bytes: u32) {
        if let Some(channel) = self.channels.get_mut(&id) {
            channel.recv.owed += u64::from(bytes);
        }
    }

    /// Grants `bytes` of credit on channel `id`.
    fn grant(&mut self, id: ChannelId, bytes: u32) {
        if let Some(channel) = self.channels.get_mut(&id) {
            channel.recv.window += u64::from(bytes);
        }
        let _queued = self.queue(&Frame::Credit { id, bytes });
    }

    /// Says this side opens nothing more; the channels open go on.
    pub fn go_away(&mut self, code: u16, reason: &str) {
        if !self.going_away {
            self.going_away = true;
            let _queued = self.queue(&Frame::GoAway { code, reason });
        }
    }

    /// Asks the other side for a `PONG` with `bytes`.
    pub fn ping(&mut self, bytes: [u8; 8]) {
        let _queued = self.queue(&Frame::Ping(bytes));
    }

    /// Bytes given for channel `id` and not sent yet.
    #[must_use]
    pub fn pending(&self, id: ChannelId) -> usize {
        self.channels
            .get(&id)
            .map_or(0, |channel| channel.send.pending.len())
    }

    /// How many more bytes channel `id` may send now.
    #[must_use]
    pub fn credit(&self, id: ChannelId) -> u64 {
        self.channels
            .get(&id)
            .map_or(0, |channel| channel.send.credit)
    }

    /// How many channels are open.
    #[must_use]
    pub fn open_channels(&self) -> usize {
        self.channels.len()
    }

    fn unanswered(&self, id: ChannelId) -> Result<(), Refused> {
        match self.channels.get(&id) {
            Some(channel) if !channel.mine && !channel.answered => Ok(()),
            Some(_) | None => Err(Refused::NoChannel),
        }
    }

    /// Writes a control frame into the queue, in the order it was asked.
    pub(crate) fn queue(&mut self, frame: &Frame<'_>) -> Result<(), Refused> {
        let mut bytes = Vec::with_capacity(frame.len());
        frame.write(&mut bytes)?;
        self.control.push_back(bytes);
        Ok(())
    }
}
