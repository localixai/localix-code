//! What a button carries (`callback_data`, at most 64 bytes): a version, what the button does
//! and a short id the channel keeps the rest under, never the rest itself. `v1:p:<short>:<n>`
//! chooses the n-th option of a permission request; `v1:o:<short>` opens a session in a topic.
//! The shorts are a bounded table: a button older than its last [`SHORTS_MOST`] siblings has
//! expired, and pressing it says so.

use std::collections::BTreeMap;

use localixd_contracts::ids::SessionId;

use crate::ids::{MessageId, OptionId, RequestId};

/// The most bytes Telegram takes in `callback_data`.
pub const DATA_MOST: usize = 64;

/// How many buttons' targets the channel keeps (S6).
pub const SHORTS_MOST: usize = 512;

/// What a button says it does, read back from its data.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Data {
    /// Choose option `index` of the permission request kept under `short`.
    Choose {
        /// The request's short id.
        short: u32,
        /// The option's place in the request's options.
        index: u8,
    },
    /// Open the session kept under `short` in a topic of its own.
    Open {
        /// The session's short id.
        short: u32,
    },
}

impl Data {
    /// The data to put on a button.
    #[must_use]
    pub fn encode(self) -> String {
        match self {
            Data::Choose { short, index } => format!("v1:p:{short:x}:{index}"),
            Data::Open { short } => format!("v1:o:{short:x}"),
        }
    }

    /// A button's data read back; `None` for any other text (another version, another bot's).
    #[must_use]
    pub fn parse(data: &str) -> Option<Self> {
        let mut parts = data.split(':');
        let (version, kind, short) = (parts.next()?, parts.next()?, parts.next()?);
        let short = u32::from_str_radix(short, 16).ok()?;
        let data = match (version, kind, parts.next()) {
            ("v1", "p", Some(index)) => Data::Choose {
                short,
                index: index.parse().ok()?,
            },
            ("v1", "o", None) => Data::Open { short },
            _ => return None,
        };
        parts.next().is_none().then_some(data)
    }
}

/// Where a permission request stands in Telegram.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Asked {
    /// Waiting for a press.
    Open,
    /// Answered with this option's name.
    Chosen(String),
    /// The turn ended before an answer.
    Closed,
}

/// A permission request shown with its buttons.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Ask {
    pub(crate) session: SessionId,
    pub(crate) request: RequestId,
    pub(crate) title: String,
    pub(crate) options: Vec<(OptionId, String)>,
    /// Its message, once Telegram said which.
    pub(crate) message: Option<MessageId>,
    pub(crate) state: Asked,
}

/// What a short id stands for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Short {
    Ask(Ask),
    Open { session: SessionId, title: String },
}

/// The table of short ids, oldest dropped first past [`SHORTS_MOST`].
#[derive(Debug, Default)]
pub(crate) struct Shorts {
    next: u32,
    kept: BTreeMap<u32, Short>,
}

impl Shorts {
    /// Keeps `short` under a new id.
    pub(crate) fn keep(&mut self, short: Short) -> u32 {
        let id = self.next;
        self.next = self.next.wrapping_add(1);
        self.kept.insert(id, short);
        while self.kept.len() > SHORTS_MOST {
            self.kept.pop_first();
        }
        id
    }

    pub(crate) fn get(&self, id: u32) -> Option<&Short> {
        self.kept.get(&id)
    }

    pub(crate) fn get_mut(&mut self, id: u32) -> Option<&mut Short> {
        self.kept.get_mut(&id)
    }

    /// The open requests of `session`, to close when its turn ends.
    pub(crate) fn open_asks(&mut self, session: &SessionId) -> impl Iterator<Item = &mut Ask> {
        self.kept.values_mut().filter_map(move |short| match short {
            Short::Ask(ask) if ask.session == *session && ask.state == Asked::Open => Some(ask),
            Short::Ask(_) | Short::Open { .. } => None,
        })
    }
}
