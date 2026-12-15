//! Why the relay ends a WebSocket, with the code and reason it sends (docs/RELAY.md, "Close
//! codes"); the close of one end of a stream that the relay passes on to the other as it came
//! ([`Passed`]); and the spread of the reconnections a restart asks for.

use crate::Span;

/// The relay's reasons to close a socket.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Close {
    /// The other side of a stream ended it, an unused spare was replaced, or a machine's link left.
    Normal,
    /// Nothing heard from the peer for the silence limit.
    Silent,
    /// A text frame on a stream.
    BinaryOnly,
    /// The `hello` did not come, or could not be read.
    BadHello,
    /// A frame over the limit.
    TooLarge,
    /// The relay restarts.
    Restarting,
    /// The proof of the device's key was wrong or did not come in time.
    Proof,
    /// No machine of this account by that id is on the link, or no stream by that id is this
    /// device's; the two are not told apart.
    Offline,
    /// A newer link of the same device took this one's place.
    Replaced,
    /// A limit on streams per device or machines per account.
    Limited,
    /// No machine's link holds the nameplate a guest asked for, now (docs/RELAY.md, "Guests").
    NoPairing,
    /// The device is not in its account's trust log: it may read and append to the log and ask
    /// to be enrolled, nothing more.
    Untrusted,
    /// The trust log removed the device.
    Removed,
    /// A token the link sent to renew its time was refused.
    Token,
    /// The device's latest token expired.
    Expired,
    /// The store of the trust logs cannot be read now: try again later.
    Unavailable,
    /// A page's enrolment socket sent a frame it may not: not its own step, out of turn, a
    /// second request, a binary frame or anything else.
    Enroll,
}

impl Close {
    /// The close frame's code.
    #[must_use]
    pub const fn code(self) -> u16 {
        match self {
            Self::Normal => 1000,
            Self::Silent => 1001,
            Self::BinaryOnly => 1003,
            Self::BadHello => 1007,
            Self::TooLarge => 1008,
            Self::Restarting => 1012,
            Self::Offline | Self::NoPairing => 4404,
            Self::Replaced => 4409,
            Self::Limited => 4429,
            Self::Proof | Self::Untrusted => 4403,
            Self::Removed => 4410,
            Self::Token | Self::Expired => 4401,
            Self::Unavailable => 1013,
            Self::Enroll => 4400,
        }
    }

    /// The close frame's reason, in the clear.
    #[must_use]
    pub const fn reason(self) -> &'static str {
        match self {
            Self::Normal => "",
            Self::Silent => "silent",
            Self::BinaryOnly => "binary frames only",
            Self::BadHello => "bad hello",
            Self::TooLarge => "message too large",
            Self::Restarting => "restarting",
            Self::Proof => "proof",
            Self::Offline => "offline",
            Self::NoPairing => "no_pairing",
            Self::Replaced => "replaced",
            Self::Limited => "limited",
            Self::Untrusted => "untrusted",
            Self::Removed => "removed",
            Self::Token => "token",
            Self::Expired => "expired",
            Self::Unavailable => "unavailable",
            Self::Enroll => "enroll",
        }
    }
}

/// The most bytes a close frame's reason holds (RFC 6455 section 5.5: 125 bytes of payload, two of
/// them the code).
const REASON_MOST: usize = 123;

/// The close an end of a stream sent, which the relay passes on to the other end as it came: the
/// machine tells the device why it would not serve it (docs/RELAY.md, "Streams"). Only a normal
/// close (`1000`) and an application's own codes (`4000` to `4999`) pass; a code that speaks of the
/// connection itself (a going away, a protocol error) is the relay's to say, never an end's.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Passed {
    code: u16,
    reason: [u8; REASON_MOST],
    length: u8,
}

impl Passed {
    /// The close `code` with `reason`, when it is one an end may pass to the other.
    #[must_use]
    pub fn new(code: u16, reason: &str) -> Option<Self> {
        let passes = code == 1000 || (4000..=4999).contains(&code);
        let length = u8::try_from(reason.len())
            .ok()
            .filter(|_| reason.len() <= REASON_MOST);
        let (true, Some(length)) = (passes, length) else {
            return None;
        };
        let mut bytes = [0_u8; REASON_MOST];
        for (to, from) in bytes.iter_mut().zip(reason.bytes()) {
            *to = from;
        }
        Some(Self {
            code,
            reason: bytes,
            length,
        })
    }

    /// The close frame's code.
    #[must_use]
    pub const fn code(&self) -> u16 {
        self.code
    }

    /// The close frame's reason, as the end sent it.
    #[must_use]
    pub fn reason(&self) -> &str {
        let bytes = self
            .reason
            .get(..usize::from(self.length))
            .unwrap_or_default();
        // Made from a `&str` in `new`, so always text; an empty reason otherwise.
        core::str::from_utf8(bytes).unwrap_or_default()
    }
}

/// When a machine should dial again after a restart's notice: `random` spread over `spread`, so
/// machines cut off together come back apart.
#[must_use]
pub fn restart_delay(random: u64, spread: Span) -> Span {
    Span::from_millis(random.checked_rem(spread.millis()).unwrap_or(0))
}

#[cfg(test)]
#[path = "close_tests.rs"]
mod tests;
