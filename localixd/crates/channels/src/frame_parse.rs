//! A frame's payload read by its type (`docs/channels.md`, "Frames"): each shape held to the
//! document, so a frame that does not fit ends the stream rather than reaching the session.

use crate::error::Protocol;
use crate::frame::{Frame, Kind};
use crate::{ChannelId, DATA_MOST};

/// The frame of `kind` on `id` whose payload is `payload`.
pub(crate) fn payload(kind: Kind, id: ChannelId, payload: &[u8]) -> Result<Frame<'_>, Protocol> {
    Ok(match kind {
        Kind::Open => open(id, payload)?,
        Kind::Accept => Frame::Accept {
            id,
            params: utf8(payload).map(str::as_bytes)?,
        },
        Kind::Reject => {
            let (code, reason) = coded(payload)?;
            Frame::Reject { id, code, reason }
        }
        Kind::Data if payload.is_empty() || payload.len() > DATA_MOST => {
            return Err(Protocol::Malformed("data of no bytes, or past 16 KiB"));
        }
        Kind::Data => Frame::Data { id, bytes: payload },
        Kind::Credit => Frame::Credit {
            id,
            bytes: credit(payload)?,
        },
        Kind::End if payload.is_empty() => Frame::End { id },
        Kind::End => return Err(Protocol::Malformed("an end that carries bytes")),
        Kind::Reset => {
            let (code, reason) = coded(payload)?;
            Frame::Reset { id, code, reason }
        }
        Kind::GoAway => {
            let (code, reason) = coded(payload)?;
            Frame::GoAway { code, reason }
        }
        Kind::Ping => Frame::Ping(eight(payload)?),
        Kind::Pong => Frame::Pong(eight(payload)?),
    })
}

fn open(id: ChannelId, payload: &[u8]) -> Result<Frame<'_>, Protocol> {
    let (&length, rest) = payload
        .split_first()
        .ok_or(Protocol::Malformed("an open with no service"))?;
    let (name, params) = rest
        .split_at_checked(usize::from(length))
        .ok_or(Protocol::Malformed(
            "an open shorter than its service's name",
        ))?;
    let named = !name.is_empty() && name.iter().all(u8::is_ascii_graphic);
    if !named {
        return Err(Protocol::Malformed("a service's name that is not ASCII"));
    }
    let service = utf8(name)?;
    let params = utf8(params)?.as_bytes();
    Ok(Frame::Open {
        id,
        service,
        params,
    })
}

fn coded(payload: &[u8]) -> Result<(u16, &str), Protocol> {
    let (code, reason) = payload
        .split_first_chunk::<2>()
        .ok_or(Protocol::Malformed("a code shorter than two bytes"))?;
    Ok((u16::from_be_bytes(*code), utf8(reason)?))
}

fn credit(payload: &[u8]) -> Result<u32, Protocol> {
    let bytes: [u8; 4] = payload
        .try_into()
        .map_err(|_shape| Protocol::Malformed("credit that is not four bytes"))?;
    match u32::from_be_bytes(bytes) {
        0 => Err(Protocol::Malformed("credit of no bytes")),
        bytes => Ok(bytes),
    }
}

fn eight(payload: &[u8]) -> Result<[u8; 8], Protocol> {
    payload
        .try_into()
        .map_err(|_shape| Protocol::Malformed("a ping that is not eight bytes"))
}

fn utf8(bytes: &[u8]) -> Result<&str, Protocol> {
    std::str::from_utf8(bytes).map_err(|_shape| Protocol::Malformed("text that is not UTF-8"))
}
