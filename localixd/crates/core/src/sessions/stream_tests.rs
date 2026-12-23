//! One session's stream, case by case: numbered updates, the limits, the book, a cursor, and a
//! replay recorded in it.

use localixd_contracts::ids::SessionId;
use localixd_contracts::stream::Cursor;
use serde_json::{Value, json};

use super::stream::{Sent, Stream};
use super::streams::{Limits, STREAM_LIMITS, Streams};
use crate::numbered::epoch_of;

fn note(text: &str) -> Value {
    json!({ "sessionId": "s", "update": { "sessionUpdate": "agent_message_chunk", "messageId": "m", "content": { "type": "text", "text": text } } })
}

fn text_of(sent: &Sent) -> String {
    sent.json.value()["update"]["content"]["text"]
        .as_str()
        .unwrap()
        .to_owned()
}

fn stream(limits: Limits, born: bool) -> Stream {
    Stream::new(epoch_of(1, 2), limits, born)
}

fn cursor(stream: &Stream, seq: u64) -> Cursor {
    stream.cursor(seq).unwrap()
}

#[test]
fn numbers_each_update_from_1_and_stamps_its_cursor_and_when_it_was_seen() {
    let mut stream = stream(STREAM_LIMITS, true);
    let first = stream.push(note("a"), 1000).unwrap().json().value();
    let second = stream.push(note("b"), 2000).unwrap().json().value();
    let stamped = &first["_meta"];
    assert_eq!(stamped["ai.localix/cursor"], cursor(&stream, 1).to_string());
    let stamped = &second["_meta"];
    assert_eq!(stamped["ai.localix/cursor"], cursor(&stream, 2).to_string());
    assert_eq!(stamped["ai.localix/at"], 2000);
    assert_eq!(stream.last(), 2);
    assert_ne!(epoch_of(1, 3), *stream.epoch());
}

#[test]
fn resumes_after_a_cursor_it_holds_says_restart_or_expired_when_it_cannot() {
    use localixd_contracts::stream::GapReason::{Expired, Restart};
    let mut stream = stream(
        Limits {
            updates: 3,
            ..STREAM_LIMITS
        },
        true,
    );
    for text in ["a", "b", "c", "d", "e"] {
        stream.push(note(text), 0);
    }
    assert_eq!(stream.floor(), 3);
    assert!(!stream.whole());
    assert_eq!(stream.resume(&cursor(&stream, 2)), Ok(2));
    let after: Vec<String> = stream.after(2).map(|sent| text_of(&sent)).collect();
    assert_eq!(after, ["c", "d", "e"]);
    assert_eq!(stream.resume(&cursor(&stream, 1)), Err(Expired));
    assert_eq!(stream.resume(&cursor(&stream, 6)), Err(Restart));
    let other = Cursor::new(epoch_of(9, 9), 4).unwrap();
    assert_eq!(stream.resume(&other), Err(Restart));
    assert_eq!(stream.resume(&cursor(&stream, 5)), Ok(5));
    assert_eq!(stream.after(5).count(), 0);
}

#[test]
fn keeps_within_its_bytes_however_few_updates() {
    let mut stream = stream(
        Limits {
            bytes: 4096,
            ..STREAM_LIMITS
        },
        true,
    );
    for _ in 0..10 {
        stream.push(note(&"x".repeat(1000)), 0);
    }
    assert!(stream.bytes() <= 4096);
    assert!(stream.after(0).count() > 0);
    assert_eq!(stream.last(), 10);
}

#[test]
fn every_stream_together_keeps_within_the_budget_the_largest_giving_first() {
    let mut streams = Streams::new(Limits {
        updates: 1000,
        bytes: 1 << 20,
        total_bytes: 20_000,
    });
    let (big, small, new) = (
        SessionId::new("big".into()),
        SessionId::new("small".into()),
        SessionId::new("new".into()),
    );
    streams.ensure(&big, || epoch_of(1, 1));
    streams.ensure(&small, || epoch_of(1, 2));
    for _ in 0..50 {
        streams.push(&big, note(&"y".repeat(300)), 0);
    }
    streams.push(&small, note("z"), 0);
    assert!(streams.total_bytes() <= 20_000);
    assert_eq!(streams.get(&small).unwrap().after(0).count(), 1);
    assert!(streams.get(&big).unwrap().after(0).count() < 50);
    streams.born(&new, epoch_of(2, 2));
    assert!(streams.get(&new).unwrap().whole());
    streams.drop(&new);
    streams.ensure(&new, || epoch_of(3, 3));
    assert_ne!(*streams.get(&new).unwrap().epoch(), epoch_of(2, 2));
    assert!(!streams.get(&new).unwrap().whole());
}

/// A replay of these texts recorded into the stream and kept as its book: the book's number.
fn replayed(stream: &mut Stream, texts: &[&str]) -> Option<u64> {
    stream.begin_replay();
    for text in texts {
        stream.record(note(text));
    }
    stream.keep_replay();
    stream.book().map(|kept| kept.number)
}

#[test]
fn a_replay_kept_is_the_start_of_the_whole_history_the_updates_after_it_follow() {
    let mut stream = stream(STREAM_LIMITS, false);
    stream.push(note("a"), 0);
    assert!(!stream.whole());
    assert_eq!(replayed(&mut stream, &["h1", "a"]), Some(1));
    stream.push(note("b"), 0);
    assert!(stream.whole());
    let all: Vec<String> = stream
        .whole_history()
        .into_iter()
        .map(|sent| text_of(&sent))
        .collect();
    assert_eq!(all, ["h1", "a", "b"]);
    let after: Vec<String> = stream.after(1).map(|sent| text_of(&sent)).collect();
    assert_eq!(after, ["b"]);
    stream.forget_history();
    assert!(!stream.whole());
    assert_eq!(stream.whole_history(), Vec::new());
}

#[test]
fn past_its_limits_the_updates_the_history_holds_go_first_then_the_history() {
    let mut stream = stream(
        Limits {
            updates: 4,
            ..STREAM_LIMITS
        },
        false,
    );
    stream.push(note("a"), 0);
    replayed(&mut stream, &["h1", "a"]);
    stream.push(note("b"), 0);
    stream.push(note("c"), 0);
    assert!(stream.whole());
    assert_eq!(stream.floor(), 2);
    stream.push(note("d"), 0);
    assert!(!stream.whole());
    let after: Vec<String> = stream.after(0).map(|sent| text_of(&sent)).collect();
    assert_eq!(after, ["b", "c", "d"]);
}

/// A step whose output is `size` bytes.
fn heavy(size: usize) -> Value {
    json!({ "sessionId": "s", "update": { "sessionUpdate": "tool_call_update", "toolCallId": "t", "rawOutput": "x".repeat(size) } })
}

#[test]
fn past_its_bytes_the_oldest_steps_go_light_before_a_word_is_dropped() {
    let mut stream = stream(
        Limits {
            bytes: 100_000,
            ..STREAM_LIMITS
        },
        true,
    );
    for _ in 0..8 {
        stream.push(note("said"), 0);
        stream.push(heavy(20_000), 0);
    }
    assert!(stream.bytes() <= 100_000);
    assert!(stream.whole());
    let book = &stream.book().unwrap().history;
    assert_eq!(book.len(), 16);
    let light = |at: usize| {
        let step = book.told(at, at + 1).next().unwrap().json.value();
        step["update"]["_meta"]["ai.localix/left"].is_number()
    };
    assert!(light(1));
    assert!(!light(15), "the newest step is whole longest");
    // The updates since the last step made light are kept for a client that comes back.
    assert_eq!(stream.resume(&cursor(&stream, 15)), Ok(15));
}

#[test]
fn a_book_that_gave_notes_up_for_other_sessions_is_not_the_most_a_replay_gives() {
    let mut stream = stream(STREAM_LIMITS, false);
    replayed(&mut stream, &["h1", "h2", "h3"]);
    assert!(stream.newest());
    stream.shed();
    assert!(!stream.whole());
    assert!(!stream.newest());
    replayed(&mut stream, &["h1", "h2", "h3"]);
    assert!(stream.newest());
}

#[test]
fn a_replay_past_the_limits_keeps_its_newest_part_never_whole() {
    let mut stream = stream(
        Limits {
            updates: 2,
            ..STREAM_LIMITS
        },
        false,
    );
    replayed(&mut stream, &["h1", "h2", "h3"]);
    assert!(!stream.whole());
    let book = stream.book().unwrap();
    assert_eq!(book.history.len(), 2);
    assert!(!book.history.complete());
}

#[test]
fn a_turn_folded_into_the_book_keeps_what_was_said_without_cursors() {
    let mut stream = stream(STREAM_LIMITS, true);
    stream.push(note("said"), 5);
    stream.push(
        json!({ "sessionId": "s", "update": { "sessionUpdate": "state_update", "state": "idle" } }),
        6,
    );
    stream.fold();
    let book = stream.book().unwrap();
    assert_eq!(book.at, 2);
    assert_eq!(book.history.len(), 1);
    let folded = book.history.told(0, 1).next().unwrap().json.value();
    assert_eq!(folded["_meta"], json!({ "ai.localix/at": 5 }));
    assert_eq!(folded["update"]["_meta"]["ai.localix/place"]["turn"], "1");
    assert!(stream.whole());
}

#[test]
fn trim_empty_skips_when_all_streams_are_live_and_evicts_idle_tombstones() {
    let mut streams = Streams::new(STREAM_LIMITS);
    for i in 0..4_200u64 {
        let id = SessionId::new(format!("s-{i:04}"));
        assert!(streams.ensure(&id, || epoch_of(1, i)));
    }
    let mut probed = 0usize;
    streams.trim_empty(4_200, |_| {
        probed += 1;
        true
    });
    assert_eq!(probed, 0, "live-only tables must not be scanned");

    let live_id = SessionId::new("s-0000".into());
    streams.trim_empty(1, |id| id == &live_id);
    assert!(streams.get(&live_id).is_some(), "live stream stays");
    assert!(
        streams.get(&SessionId::new("s-0001".into())).is_none(),
        "idle tombstones past the cap are evicted"
    );
    assert!(
        streams.get(&SessionId::new("s-4199".into())).is_some(),
        "half the tombstone window stays warm"
    );
}
