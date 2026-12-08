//! The ids the channel routes by, each its own type so one is never taken for another (P3,
//! type-newtype-ids): Telegram's numbers, the texts the agent's side names, and the channel's own
//! counters for the calls and sessions it asks the shell for.

/// A Telegram number id: users, chats, topics and messages are all integers on the wire.
macro_rules! number_id {
    ($(#[$doc:meta])* $name:ident) => {
        $(#[$doc])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
        pub struct $name(i64);

        impl $name {
            /// The id as Telegram sends it.
            #[must_use]
            pub const fn new(id: i64) -> Self {
                Self(id)
            }

            /// The number to send back to Telegram.
            #[must_use]
            pub const fn get(self) -> i64 {
                self.0
            }
        }
    };
}

/// A text id the channel carries and compares and never reads into.
macro_rules! text_id {
    ($(#[$doc:meta])* $name:ident) => {
        $(#[$doc])*
        #[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
        pub struct $name(String);

        impl $name {
            /// Wraps the text as it was given.
            #[must_use]
            pub fn new(text: impl Into<String>) -> Self {
                Self(text.into())
            }

            /// The text to send back.
            #[must_use]
            pub fn as_str(&self) -> &str {
                &self.0
            }
        }
    };
}

/// A counter the channel hands out, from 1, never reused within one channel.
macro_rules! counter_id {
    ($(#[$doc:meta])* $name:ident) => {
        $(#[$doc])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
        pub struct $name(pub(crate) u64);

        impl $name {
            /// The number, counted from 1 in the order the channel made them.
            #[must_use]
            pub const fn get(self) -> u64 {
                self.0
            }
        }
    };
}

number_id!(
    /// A Telegram user (`from.id`): who wrote or pressed.
    UserId
);
number_id!(
    /// A Telegram chat (`chat.id`); a private chat's id is its user's.
    ChatId
);
number_id!(
    /// A topic of the private chat (`message_thread_id`): one per session.
    ThreadId
);
number_id!(
    /// A message in a chat (`message_id`).
    MessageId
);

text_id!(
    /// A pressed button's query (`callback_query.id`), answered once with `answerCallbackQuery`.
    CallbackId
);
text_id!(
    /// A permission request the agent made, as the shell names it to answer it.
    RequestId
);
text_id!(
    /// One option of a permission request (ACP's `optionId`).
    OptionId
);
text_id!(
    /// One tool call of a turn (ACP's `toolCallId`).
    ToolId
);

counter_id!(
    /// One Bot API call the channel asked for; its outcome comes back under it.
    CallId
);
counter_id!(
    /// One new session the channel asked the shell to start.
    NewRequest
);

/// The most a pairing code may be: Telegram's `start` parameter is 1 to 64 characters.
pub const CODE_MOST: usize = 64;

/// Why a text is not a pairing code.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("a pairing code is 1 to 64 of A-Z, a-z, 0-9, _ and -, not {0:?}")]
pub struct PairingCodeError(pub String);

/// The one-time code of a pairing link, `t.me/<bot>?start=<code>`: what Telegram's deep link
/// carries (1 to 64 of `A-Za-z0-9_-`). Its randomness is the shell's (P1).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PairingCode(String);

impl PairingCode {
    /// The code as the link and `/start` carry it.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for PairingCode {
    type Error = PairingCodeError;

    fn try_from(text: String) -> Result<Self, Self::Error> {
        let fits = (1..=CODE_MOST).contains(&text.len())
            && text
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-');
        if fits {
            Ok(Self(text))
        } else {
            Err(PairingCodeError(text))
        }
    }
}
