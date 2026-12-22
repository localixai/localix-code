//! What two devices of an account tell each other in the IK handshake between them (`docs/link.md`,
//! "Connecting to a machine"): where each one's copy of the log stands, so a device behind
//! catches up from the relay and a relay that showed them different logs is seen (a split). Each
//! says it in the params of the stream's `acp` channel, `{"trust":{"logId","seq","head"}}`; a log
//! with no entry says `{"seq":0}` alone.

use serde_json::{Value, json};

use crate::ids::{Hash, LogId, hex};
use crate::log::Head;

/// The most bytes of a peer's params that are read; past it they are no head.
pub const MAX_PAYLOAD_BYTES: usize = 60 * 1024;

fn head_json(head: &Head) -> Value {
    match head.log {
        Some(log) => json!({
            "logId": hex(log.as_bytes()),
            "seq": head.seq,
            "head": hex(head.head.as_bytes()),
        }),
        None => json!({ "seq": 0 }),
    }
}

fn read_head(value: &Value) -> Option<Head> {
    let object = value.as_object()?;
    let seq = object.get("seq")?.as_u64()?;
    match (object.get("logId"), object.get("head"), object.len()) {
        (None, None, 1) if seq == 0 => Some(Head {
            log: None,
            seq: 0,
            head: Hash::ZERO,
        }),
        (Some(log), Some(head), 3) if seq > 0 => Some(Head {
            log: Some(LogId::parse(log.as_str()?)?),
            seq,
            head: Hash::parse(head.as_str()?)?,
        }),
        _ => None,
    }
}

/// What this device says: `head`.
#[must_use]
pub fn answer(head: &Head) -> Vec<u8> {
    json!({ "trust": head_json(head) }).to_string().into_bytes()
}

/// Reads what the peer says: its head.
#[must_use]
pub fn read_answer(payload: &[u8]) -> Option<Head> {
    if payload.len() > MAX_PAYLOAD_BYTES {
        return None;
    }
    let value: Value = serde_json::from_slice(payload).ok()?;
    let object = value.as_object()?;
    if object.len() != 1 {
        return None;
    }
    read_head(object.get("trust")?)
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken expectation is the test's failure"
)]
mod tests {
    use super::*;

    #[test]
    fn a_head_goes_there_and_back() {
        let head = Head {
            log: Some(LogId::from_bytes([10; 16])),
            seq: 4,
            head: Hash::from_bytes([7; 32]),
        };
        assert_eq!(read_answer(&answer(&head)), Some(head));
        let none = Head {
            log: None,
            seq: 0,
            head: Hash::ZERO,
        };
        assert_eq!(read_answer(&answer(&none)), Some(none));
    }

    #[test]
    fn anything_else_is_refused() {
        for bad in [
            &b""[..],
            br#"{"jsonrpc":"2.0","id":0,"method":"initialize"}"#,
            br#"{"trust":{"seq":0},"x":1}"#,
            br#"{"trust":{"seq":1}}"#,
            br#"{"trust":{"seq":0,"head":"00"}}"#,
            br#"{"trust":"text"}"#,
        ] {
            assert_eq!(read_answer(bad), None);
        }
    }
}
