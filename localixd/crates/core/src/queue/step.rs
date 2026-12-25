//! What is asked of a session's queue, one at a time: a client's call, decided on the queue as the
//! store has it, written, and only then done and answered; and the writes of what happened
//! already ([`Step::Gone`], [`Step::Waits`]), which nobody waits for. What each comes to is
//! `decide.rs`'s.

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::queue::PromptKey;
use localixd_contracts::ids::SessionId;
use localixd_contracts::store::QueueWrite;

use super::item::Item;
use crate::machine::Caller;

/// Something asked of a line, waiting for the write before it.
#[derive(Debug, PartialEq)]
pub(super) enum Step {
    /// `queue/put`.
    Put {
        from: Caller,
        item: Box<Item>,
        instead: Vec<PromptKey>,
        /// It lets a queue that stands go on, said when it had been made to stand so often.
        resume: Option<u64>,
    },
    /// `queue/get`.
    Get { from: Caller, key: PromptKey },
    /// `queue/remove`.
    Remove { from: Caller, key: PromptKey },
    /// `queue/now`; `cancel` is whether its device may stop a turn.
    Now {
        from: Caller,
        key: PromptKey,
        cancel: bool,
        /// How often the queue had been made to stand when it was said ([`Line::stands`]).
        stands: u64,
    },
    /// `queue/resume`.
    Resume { from: Caller, stands: u64 },
    /// These left the queue already, each sent or not.
    Gone(Vec<(PromptKey, bool)>),
    /// This one waits again already: written as it stands by then, its place and whether it may
    /// have gone, as a call before it in line may have moved it.
    Waits(PromptKey),
}

/// What a write means once the store has kept it.
#[derive(Debug, PartialEq)]
pub(super) enum Then {
    /// The session is one the store knows: calls on its queue are decided from now on.
    Known,
    /// The prompt is in the queue, in the place of `instead`, or on its way (`going`).
    Put {
        from: Caller,
        item: Box<Item>,
        instead: Vec<PromptKey>,
        /// The queue goes on with it, as [`Step::Put`] has it.
        resume: Option<u64>,
        going: bool,
    },
    /// The prompt is out of the queue.
    Removed { from: Caller, key: PromptKey },
    /// The prompt is first, and the queue goes on.
    First {
        from: Caller,
        key: PromptKey,
        place: i64,
        cancel: bool,
        stands: u64,
    },
    /// The first prompt is marked as on its way.
    Armed(PromptKey),
    /// Nothing more: it happened before it was written.
    Told,
}

impl Then {
    /// Whether a prompt is on its way once it is kept.
    pub(super) const fn arms(&self) -> bool {
        matches!(self, Self::Armed(_) | Self::Put { going: true, .. })
    }

    /// Whether it puts a prompt.
    pub(super) const fn puts(&self) -> bool {
        matches!(self, Self::Put { .. })
    }

    /// Whether it puts a prompt whose device is let in no more.
    pub(super) const fn unowned(&self) -> bool {
        matches!(self, Self::Put { item, .. } if item.grant.is_none())
    }

    /// Who waits for it.
    pub(super) const fn from(&self) -> Option<Caller> {
        match self {
            Self::Put { from, .. } | Self::Removed { from, .. } | Self::First { from, .. } => {
                Some(*from)
            }
            Self::Known | Self::Armed(_) | Self::Told => None,
        }
    }

    /// The prompt it puts keeps its device's grant as it is `now`.
    pub(super) fn regrant(&mut self, now: &impl Fn(&Item) -> Option<DeviceGrant>) {
        if let Self::Put { item, .. } = self {
            item.grant = now(item);
        }
    }
}

impl Step {
    /// Whether it puts a prompt.
    pub(super) const fn puts(&self) -> bool {
        matches!(self, Self::Put { .. })
    }

    /// Who waits for it.
    pub(super) const fn from(&self) -> Option<Caller> {
        match self {
            Self::Put { from, .. }
            | Self::Get { from, .. }
            | Self::Remove { from, .. }
            | Self::Now { from, .. }
            | Self::Resume { from, .. } => Some(*from),
            Self::Gone(_) | Self::Waits(_) => None,
        }
    }

    /// The prompt it puts keeps its device's grant as it is `now`.
    pub(super) fn regrant(&mut self, now: &impl Fn(&Item) -> Option<DeviceGrant>) {
        if let Self::Put { item, .. } = self {
            item.grant = now(item);
        }
    }
}

/// A change of the session `session` with nothing in it yet, at `now` on the wall clock.
pub(super) fn write(session: &SessionId, now: u64) -> QueueWrite {
    QueueWrite {
        session: session.clone(),
        gone: Vec::new(),
        put: None,
        moved: Vec::new(),
        now,
        kept_until: now.saturating_add(super::spent::KEPT_MS),
    }
}
