//! Whom the bot belongs to, as typestate (P3): no pairing, then waiting for one code until a
//! moment, then paired with one person in one private chat. Only `/start <code>` written in a
//! private chat, with the code given, before its time is up, pairs; nothing else moves a
//! waiting bot, and a paired one never pairs again (a new owner is a new bot, made by the person
//! on the daemon's side).

use localixd_contracts::time::Now;

use crate::ids::{ChatId, PairingCode, UserId};
use crate::update::Message;

/// A bot waiting for its owner's `/start <code>`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Waiting {
    code: PairingCode,
    until: Now,
}

/// A bot paired with its owner.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Paired {
    /// The owner.
    pub user: UserId,
    /// The owner's private chat with the bot.
    pub chat: ChatId,
}

impl Waiting {
    /// Waiting for `code` until `until`.
    #[must_use]
    pub fn new(code: PairingCode, until: Now) -> Self {
        Self { code, until }
    }

    /// When the code stops being good.
    #[must_use]
    pub fn until(&self) -> Now {
        self.until
    }

    /// Whether the code's time is up at `now`.
    #[must_use]
    pub fn expired(&self, now: Now) -> bool {
        self.until <= now
    }

    /// The pairing `message` makes at `now`, when it is the owner's `/start <code>`.
    #[must_use]
    pub fn pair(&self, message: &Message, now: Now) -> Option<Paired> {
        let user = message.user?;
        let code = start_code(&message.text)?;
        let right = message.private && !self.expired(now) && code == self.code.as_str();
        right.then_some(Paired {
            user,
            chat: message.chat,
        })
    }
}

/// The code of `/start <code>` (or `/start@bot <code>`), the deep link's message.
fn start_code(text: &str) -> Option<&str> {
    let mut words = text.split_whitespace();
    let command = words.next()?;
    let code = words.next()?;
    let start = command == "/start" || command.starts_with("/start@");
    (start && words.next().is_none()).then_some(code)
}

/// Where the bot stands.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Pairing {
    /// Nobody's yet, and not waiting.
    Unpaired,
    /// Waiting for a code.
    Waiting(Waiting),
    /// Paired.
    Paired(Paired),
}
