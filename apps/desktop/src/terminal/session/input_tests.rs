//! Tests of `input`: a call's text as the daemon is told it.

use serde_json::{Value, json};

use super::typed;

fn told(events: Vec<super::TerminalInput>) -> Vec<Value> {
    (events.into_iter())
        .map(|event| serde_json::to_value(event).unwrap())
        .collect()
}

#[test]
fn one_line_goes_as_typed_with_its_enter() {
    let (first, after) = typed("ls -la\n");
    assert_eq!(told(first), [json!({"type": "text", "text": "ls -la\r"})]);
    assert!(after.is_empty());
    let (first, after) = typed("");
    assert!(first.is_empty() && after.is_empty());
}

#[test]
fn lines_go_as_one_paste_and_their_enters_after_it() {
    let (first, after) = typed("one\r\ntwo\n\n");
    assert_eq!(told(first), [json!({"type": "paste", "text": "one\rtwo"})]);
    assert_eq!(
        told(after),
        [
            json!({"type": "key", "code": "Enter"}),
            json!({"type": "key", "code": "Enter"})
        ]
    );
}
