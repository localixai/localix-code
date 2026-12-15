//! What two devices of an account tell each other in the IK handshake between them (`docs/link.md`,
//! "Connecting to a machine"): where each one's copy of the log stands, so a device behind
//! catches up from the relay and a relay that showed them different logs is seen (a split). The
//! first message carries `{"trust":{"logId","seq","head"},"acp":<the client's initialize>}`, the
//! answer `{"trust":{…}}`. A log with no entry says `{"seq":0}` alone.

use serde_json::{Map, Value, json};

use crate::ids::{Hash, LogId, hex};
use crate::log::Head;

/// The most bytes a payload may hold: the head and a client's `initialize`.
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

/// The first message's payload: `head` and the client's `initialize` (JSON text).
///
/// # Errors
/// The `initialize` is not JSON.
pub fn opening(head: &Head, initialize: &str) -> Result<Vec<u8>, serde_json::Error> {
    let acp: Value = serde_json::from_str(initialize)?;
    Ok(json!({ "trust": head_json(head), "acp": acp })
        .to_string()
        .into_bytes())
}

/// The answer's payload: `head`.
#[must_use]
pub fn answer(head: &Head) -> Vec<u8> {
    json!({ "trust": head_json(head) }).to_string().into_bytes()
}

/// Reads a first message's payload: the peer's head and its `initialize`, as JSON text.
#[must_use]
pub fn read_opening(payload: &[u8]) -> Option<(Head, Vec<u8>)> {
    if payload.len() > MAX_PAYLOAD_BYTES {
        return None;
    }
    let value: Value = serde_json::from_slice(payload).ok()?;
    let object: &Map<String, Value> = value.as_object()?;
    if object.len() != 2 {
        return None;
    }
    let head = read_head(object.get("trust")?)?;
    let acp = object.get("acp")?;
    acp.is_object()
        .then(|| (head, acp.to_string().into_bytes()))
}

/// Reads an answer's payload: the peer's head.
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
    fn a_head_and_an_initialize_go_there_and_back() {
        let head = Head {
            log: Some(LogId::from_bytes([10; 16])),
            seq: 4,
            head: Hash::from_bytes([7; 32]),
        };
        let first = opening(&head, r#"{"jsonrpc":"2.0","id":0,"method":"initialize"}"#).unwrap();
        let (read, acp) = read_opening(&first).unwrap();
        assert_eq!(read, head);
        let acp: Value = serde_json::from_slice(&acp).unwrap();
        assert_eq!(acp["method"], "initialize");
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
            &br#"{"jsonrpc":"2.0","id":0,"method":"initialize"}"#[..],
            br#"{"trust":{"seq":0},"acp":{},"x":1}"#,
            br#"{"trust":{"seq":1},"acp":{}}"#,
            br#"{"trust":{"seq":0},"acp":"text"}"#,
        ] {
            assert_eq!(read_opening(bad), None);
        }
        assert_eq!(read_answer(b""), None);
    }
}
