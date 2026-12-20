//! What breaks the protocol, which ends the stream (`4400 protocol`), and why a call of the caller
//! was refused, which ends nothing.

/// A frame the protocol refuses: the stream ends.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum Protocol {
    /// A record whose plaintext does not split into frames, or a frame of another shape.
    #[error("a malformed frame: {0}")]
    Malformed(&'static str),
    /// A frame type no version of this protocol has.
    #[error("an unknown frame type {0:#04x}")]
    UnknownKind(u8),
    /// An `OPEN` with an id of the wrong side, or not above that side's last.
    #[error("channel {0} cannot be opened by that side now")]
    BadId(u32),
    /// A frame for a channel never opened.
    #[error("channel {0} was never opened")]
    Unknown(u32),
    /// `DATA` past the credit given.
    #[error("channel {0} sent past its credit")]
    PastCredit(u32),
    /// `DATA` or `END` on a direction that ended.
    #[error("channel {0} sent after its end")]
    AfterEnd(u32),
    /// An answer (`ACCEPT`, `REJECT`) for a channel the other side did not open from here.
    #[error("channel {0} was answered twice or by its opener")]
    BadAnswer(u32),
    /// Credit past what a channel can count.
    #[error("channel {0} was given more credit than can be counted")]
    CreditOverflow(u32),
}

/// A call refused, with nothing changed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Refused {
    /// The stream holds its most channels.
    #[error("too many channels are open")]
    TooMany,
    /// The other side said it goes away: nothing new opens.
    #[error("the other side is going away")]
    GoingAway,
    /// No such open channel, or not in the state the call needs.
    #[error("no such channel")]
    NoChannel,
    /// Every id of this side was used.
    #[error("no id is left")]
    NoId,
    /// A name or a payload past what a frame holds.
    #[error("too long for a frame")]
    TooLong,
}
