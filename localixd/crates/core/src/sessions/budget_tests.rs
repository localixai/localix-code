//! The one memory budget of every session's stream while a history is read back: what is being
//! read is what a person waits for, so the other sessions make room for it.

use localixd_contracts::ids::SessionId;
use serde_json::{Value, json};

use super::stream::Stream;
use super::streams::{Limits, Streams};
use crate::numbered::epoch_of;

/// The bytes of all streams together, in these tests.
const BUDGET: usize = 20_000;

fn note(text: &str) -> Value {
    json!({ "sessionId": "s", "update": { "sessionUpdate": "agent_message", "messageId": "m", "content": [{ "type": "text", "text": text }] } })
}

/// Streams within [`BUDGET`], `others` of them filled to it, and the session about to be read.
fn filled(others: u64) -> (Streams, SessionId) {
    let mut streams = Streams::new(Limits {
        updates: 1000,
        bytes: 1 << 20,
        total_bytes: BUDGET,
    });
    for other in 0..others {
        let id = SessionId::new(format!("other-{other}"));
        streams.ensure(&id, || epoch_of(1, other));
        for _ in 0..100 {
            streams.push(&id, note(&"y".repeat(300)), 0);
        }
    }
    let read = SessionId::new("read".into());
    streams.ensure(&read, || epoch_of(2, 1));
    (streams, read)
}

/// The harness gives a history of `count` messages.
fn replayed(streams: &mut Streams, id: &SessionId, count: usize) {
    streams.counted(id, Stream::begin_replay);
    for at in 0..count {
        let text = format!("{at} {}", "x".repeat(300));
        streams.counted(id, |stream| stream.record(note(&text)));
    }
    streams.counted(id, Stream::keep_replay);
}

#[test]
fn a_history_read_back_with_the_budget_full_is_kept_whole_the_others_making_room() {
    let (mut streams, read) = filled(4);
    replayed(&mut streams, &read, 20);
    let stream = streams.get(&read).unwrap();
    assert_eq!(stream.book().map(|kept| kept.history.len()), Some(20));
    assert!(stream.whole() && stream.newest());
    assert!(streams.total_bytes() <= BUDGET);
}

#[test]
fn a_history_past_the_whole_budget_keeps_its_newest_part_and_is_read_again_next_time() {
    let (mut streams, read) = filled(1);
    replayed(&mut streams, &read, 200);
    let stream = streams.get(&read).unwrap();
    let kept = stream.book().unwrap();
    let last = kept
        .history
        .told(kept.history.len() - 1, kept.history.len());
    let last = last.last().unwrap().json.value();
    let text = last["update"]["content"][0]["text"].as_str().unwrap();
    assert!(text.starts_with("199 "), "{text}");
    assert!(!kept.history.complete());
    assert!(!stream.newest(), "its harness has more of it to give");
    assert!(streams.total_bytes() <= BUDGET);
}
