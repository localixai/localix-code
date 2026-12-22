//! One line of a connection as anyone could send it, before any version or method is known
//! (`localixd_acp::envelope`, V5): reading never panics; a line that is a message is JSON whose
//! members are the message's, and written back it reads as the same message; a line that is none
//! is answered with a bounded piece of it at most, under an id the line itself holds.
//!
//!   cargo +nightly fuzz run acp_line fuzz/corpus/acp_line

#![no_main]

use libfuzzer_sys::fuzz_target;
use localixd_acp::envelope::{self, Id, Message, Unread};
use serde_json::Value;

fn id_of(held: &Value) -> Value {
    held.get("id").cloned().unwrap_or(Value::Null)
}

fuzz_target!(|data: &[u8]| {
    let Ok(line) = std::str::from_utf8(data) else {
        return;
    };
    let held = serde_json::from_str::<Value>(line).ok();
    let message = match Message::read(line) {
        Ok(message) => message,
        Err(Unread::Refused { id, error }) => {
            let said = serde_json::to_string(&error).expect("an error is JSON");
            assert!(said.len() < 2_000, "{} bytes sent back", said.len());
            if id != Id::Null {
                let held = held.expect("an id was read from JSON");
                assert_eq!(serde_json::to_value(&id).unwrap(), id_of(&held));
            }
            return;
        }
        Err(Unread::Answer(id)) => {
            let held = held.expect("an answer is JSON");
            if let Some(id) = id {
                assert_eq!(serde_json::to_value(&id).unwrap(), id_of(&held));
            }
            return;
        }
    };
    let held = held.expect("a message is JSON");
    assert_eq!(held["jsonrpc"], "2.0");
    let written = match &message {
        Message::Request { id, method, params } => {
            assert_eq!(held["method"], *method);
            envelope::request(id, method, Some(params))
        }
        Message::Notification { method, params } => {
            assert!(held.get("id").is_none());
            envelope::notification(method, Some(params))
        }
        Message::Answer { id, result } => envelope::answer(id, result.as_ref()),
    };
    let written = written.expect("a message writes back");
    assert!(!written.contains('\n'), "a message is one line");
    assert_eq!(Message::read(&written), Ok(message));
});
