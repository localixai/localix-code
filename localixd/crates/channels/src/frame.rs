//! The frames of `docs/channels.md`, "Frames": `type (u8) || channel (u32) || length (u16) ||
//! payload`, read borrowing the record they came in and written into the caller's buffer. Every
//! shape the document refuses is refused here, so the session sees only frames of a known form.

use crate::error::{Protocol, Refused};
use crate::{ChannelId, DATA_MOST};

/// A frame's header: its type, its channel and its payload's length.
pub(crate) const HEADER: usize = 7;

/// A frame's type, as its first byte names it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// `0x01`.
    Open,
    /// `0x02`.
    Accept,
    /// `0x03`.
    Reject,
    /// `0x04`.
    Data,
    /// `0x05`.
    Credit,
    /// `0x06`.
    End,
    /// `0x07`.
    Reset,
    /// `0x08`.
    GoAway,
    /// `0x09`.
    Ping,
    /// `0x0A`.
    Pong,
}

impl Kind {
    const fn byte(self) -> u8 {
        match self {
            Self::Open => 0x01,
            Self::Accept => 0x02,
            Self::Reject => 0x03,
            Self::Data => 0x04,
            Self::Credit => 0x05,
            Self::End => 0x06,
            Self::Reset => 0x07,
            Self::GoAway => 0x08,
            Self::Ping => 0x09,
            Self::Pong => 0x0A,
        }
    }

    const fn of(byte: u8) -> Option<Self> {
        Some(match byte {
            0x01 => Self::Open,
            0x02 => Self::Accept,
            0x03 => Self::Reject,
            0x04 => Self::Data,
            0x05 => Self::Credit,
            0x06 => Self::End,
            0x07 => Self::Reset,
            0x08 => Self::GoAway,
            0x09 => Self::Ping,
            0x0A => Self::Pong,
            _ => return None,
        })
    }
}

/// One frame, borrowing the bytes it was read from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Frame<'a> {
    /// A channel opened to `service` with its params (a JSON object, or empty for `{}`).
    Open {
        /// The channel.
        id: ChannelId,
        /// The service's name.
        service: &'a str,
        /// A JSON object's bytes; empty for `{}`.
        params: &'a [u8],
    },
    /// The channel is served; the service's answer (a JSON object, or empty).
    Accept {
        /// The channel.
        /// The channel.
        id: ChannelId,
        /// A JSON object's bytes; empty for `{}`.
        /// A JSON object's bytes; empty for `{}`.
        params: &'a [u8],
    },
    /// The channel is not served.
    Reject {
        /// The channel.
        id: ChannelId,
        /// What it means, by HTTP's codes (`docs/channels.md`, "Codes").
        code: u16,
        /// Why, for a log.
        reason: &'a str,
    },
    /// Bytes of the channel's stream.
    Data {
        /// The channel.
        /// The channel.
        id: ChannelId,
        /// The bytes.
        /// The bytes.
        bytes: &'a [u8],
    },
    /// More bytes the receiver may be sent on the channel.
    Credit {
        /// The channel.
        /// The channel.
        id: ChannelId,
        /// The bytes.
        /// The bytes.
        bytes: u32,
    },
    /// The sender sends no more data on the channel.
    End {
        /// The channel.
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
        reason: &'a str,
    },
    /// The sender opens nothing more.
    GoAway {
        /// What it means, by HTTP's codes (`docs/channels.md`, "Codes").
        /// What it means, by HTTP's codes (`docs/channels.md`, "Codes").
        code: u16,
        /// Why, for a log.
        /// Why, for a log.
        reason: &'a str,
    },
    /// Asks for a `PONG` with the same bytes.
    Ping([u8; 8]),
    /// Answers a `PING`.
    Pong([u8; 8]),
}

impl Frame<'_> {
    /// The frame's channel; 0 for the stream's own frames.
    #[must_use]
    pub const fn id(&self) -> ChannelId {
        match self {
            Self::Open { id, .. }
            | Self::Accept { id, .. }
            | Self::Reject { id, .. }
            | Self::Data { id, .. }
            | Self::Credit { id, .. }
            | Self::End { id }
            | Self::Reset { id, .. } => *id,
            Self::GoAway { .. } | Self::Ping(_) | Self::Pong(_) => 0,
        }
    }

    const fn kind(&self) -> Kind {
        match self {
            Self::Open { .. } => Kind::Open,
            Self::Accept { .. } => Kind::Accept,
            Self::Reject { .. } => Kind::Reject,
            Self::Data { .. } => Kind::Data,
            Self::Credit { .. } => Kind::Credit,
            Self::End { .. } => Kind::End,
            Self::Reset { .. } => Kind::Reset,
            Self::GoAway { .. } => Kind::GoAway,
            Self::Ping(_) => Kind::Ping,
            Self::Pong(_) => Kind::Pong,
        }
    }

    /// How many bytes the frame takes, its header included.
    #[must_use]
    #[expect(
        clippy::len_without_is_empty,
        reason = "a frame is never empty: its header is seven bytes"
    )]
    pub const fn len(&self) -> usize {
        HEADER
            + match self {
                Self::Open {
                    service, params, ..
                } => 1 + service.len() + params.len(),
                Self::Accept { params, .. } => params.len(),
                Self::Reject { reason, .. }
                | Self::Reset { reason, .. }
                | Self::GoAway { reason, .. } => 2 + reason.len(),
                Self::Data { bytes, .. } => bytes.len(),
                Self::Credit { .. } => 4,
                Self::End { .. } => 0,
                Self::Ping(_) | Self::Pong(_) => 8,
            }
    }

    /// Appends the frame to `out`.
    ///
    /// # Errors
    /// [`Refused::TooLong`] when its payload is past a frame's length, a service's name past 255
    /// bytes, or `DATA` past [`DATA_MOST`].
    pub fn write(&self, out: &mut Vec<u8>) -> Result<(), Refused> {
        let payload = self.len() - HEADER;
        let length = u16::try_from(payload).map_err(|_too_long| Refused::TooLong)?;
        if matches!(self, Self::Data { bytes, .. } if bytes.len() > DATA_MOST) {
            return Err(Refused::TooLong);
        }
        out.push(self.kind().byte());
        out.extend_from_slice(&self.id().to_be_bytes());
        out.extend_from_slice(&length.to_be_bytes());
        match self {
            Self::Open {
                service, params, ..
            } => {
                out.push(u8::try_from(service.len()).map_err(|_too_long| Refused::TooLong)?);
                out.extend_from_slice(service.as_bytes());
                out.extend_from_slice(params);
            }
            Self::Accept { params, .. } => out.extend_from_slice(params),
            Self::Reject { code, reason, .. }
            | Self::Reset { code, reason, .. }
            | Self::GoAway { code, reason } => {
                out.extend_from_slice(&code.to_be_bytes());
                out.extend_from_slice(reason.as_bytes());
            }
            Self::Data { bytes, .. } => out.extend_from_slice(bytes),
            Self::Credit { bytes, .. } => out.extend_from_slice(&bytes.to_be_bytes()),
            Self::End { .. } => {}
            Self::Ping(bytes) | Self::Pong(bytes) => out.extend_from_slice(bytes),
        }
        Ok(())
    }

    /// The first frame of `bytes` and what follows it.
    ///
    /// # Errors
    /// [`Protocol`] for a frame of a shape `docs/channels.md` refuses.
    pub fn read(bytes: &[u8]) -> Result<(Frame<'_>, &[u8]), Protocol> {
        let (head, rest) = bytes
            .split_first_chunk::<HEADER>()
            .ok_or(Protocol::Malformed("a frame shorter than its header"))?;
        let [kind, a, b, c, d, high, low] = *head;
        let kind = Kind::of(kind).ok_or(Protocol::UnknownKind(kind))?;
        let id = u32::from_be_bytes([a, b, c, d]);
        let length = usize::from(u16::from_be_bytes([high, low]));
        let (payload, rest) = rest
            .split_at_checked(length)
            .ok_or(Protocol::Malformed("a frame longer than its record"))?;
        let frame = crate::frame_parse::payload(kind, id, payload)?;
        let stream_own = matches!(kind, Kind::GoAway | Kind::Ping | Kind::Pong);
        if stream_own != (id == 0) {
            return Err(Protocol::Malformed("a frame on the wrong channel"));
        }
        Ok((frame, rest))
    }
}
