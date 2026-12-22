//! Latest turns first: a session opened with `_ai.localix/tail` is sent the newest part of its
//! book, and reads older parts a page at a time (`_ai.localix/session/history`), so a long history
//! never crosses the link at once. Pages are cut from the stream's book; a mark names the book it
//! was cut from, so a mark into a history replaced or dropped since is answered `expired`. Pages
//! are read from memory, never from the harness.

use localixd_contracts::json::Json;
use localixd_contracts::stream::{Epoch, HistoryMark};
use serde::Serialize;
use serde_json::value::RawValue;
use serde_json::{Value, json};

use super::book::Bounds;
use super::stream::{Kept, Stream};

/// `ai.localix/history` for a client given the book from note `start` on: where older history is
/// read (`older`), and whether all of it can be read.
pub(crate) fn older_of(epoch: &Epoch, kept: &Kept, start: usize) -> Value {
    let older = (start > 0).then_some(kept.number).and_then(|book| {
        // Counted from the first note ever, so a mark stands while older notes are dropped.
        let at = u64::try_from(start + kept.history.dropped()).ok()?;
        HistoryMark::new(epoch.clone(), book, at)
    });
    let complete = kept.history.complete() && (start == 0 || older.is_some());
    match older {
        Some(mark) => json!({ "older": mark.to_string(), "complete": complete }),
        None => json!({ "complete": complete }),
    }
}

/// A page of older history as it is answered (`SessionHistoryResult`), its updates the texts they
/// are.
#[derive(Serialize)]
struct Older {
    #[serde(flatten)]
    history: Value,
    updates: Vec<Box<RawValue>>,
}

/// `_ai.localix/session/history`'s answer: the page of the book before `before`, oldest first,
/// each update as the replay had it (no cursor), a subagent's naming its session, and before them
/// what they need said of it (`announced.rs`); `expired` when the mark is not into the book
/// the stream keeps now.
pub(crate) fn page(stream: Option<&Stream>, before: &HistoryMark, bounds: Bounds) -> Json {
    let kept = stream.and_then(|stream| Some((stream, stream.book()?)));
    let valid = kept.filter(|(stream, kept)| {
        before.epoch() == stream.epoch()
            && before.book() == kept.number
            && place(before) <= kept.history.dropped() + kept.history.len()
    });
    let Some((stream, kept)) = valid else {
        return json!({ "complete": false, "updates": [], "expired": true }).into();
    };
    let end = place(before).saturating_sub(kept.history.dropped());
    let (start, notes) = kept.history.newest_before(end, bounds);
    let older = Older {
        history: older_of(stream.epoch(), kept, start),
        updates: (kept
            .history
            .older((start, end), notes, stream.chat())
            .iter())
        .filter_map(|note| note.update_in(stream.chat()))
        .collect(),
    };
    Json::of(&older).unwrap_or_else(|_never| Value::Null.into())
}

/// The place a mark is of, counted from the first note ever.
fn place(mark: &HistoryMark) -> usize {
    usize::try_from(mark.index()).unwrap_or(usize::MAX)
}

impl super::Sessions {
    /// `_ai.localix/session/history`: a page of the book, from memory.
    pub(super) fn history(
        &self,
        world: &mut crate::World,
        from: crate::machine::Caller,
        request: &localixd_contracts::ext::sessions::SessionHistoryParams,
    ) {
        let page = page(
            self.streams.get(&request.session_id),
            &request.before,
            Bounds::of(request.bounds),
        );
        world.answer_written(from.conn, from.req, Ok(page));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sessions::streams::STREAM_LIMITS;
    use crate::sessions::streams::epoch_of;

    fn update(tag: &str, n: usize) -> Value {
        json!({ "sessionId": "s", "update": { "sessionUpdate": tag, "messageId": format!("m{n}"), "content": { "type": "text", "text": "x" } } })
    }

    fn turns(count: usize) -> Stream {
        let mut stream = Stream::new(epoch_of(4, 4), STREAM_LIMITS, false);
        stream.begin_replay();
        for n in 0..count {
            stream.record(update("user_message_chunk", n));
            stream.record(update("agent_message_chunk", n));
        }
        stream.keep_replay();
        stream
    }

    fn one_turn() -> Bounds {
        Bounds {
            turns: 1,
            bytes: 1 << 20,
            light: false,
        }
    }

    #[test]
    fn a_page_before_a_mark_moves_back_a_turn_at_a_time_to_the_start() {
        let stream = turns(3);
        let book = stream.book().unwrap();
        let (start, _) = book.history.newest_before(book.history.len(), one_turn());
        assert_eq!(start, 4);
        let meta = older_of(stream.epoch(), book, start);
        let mark: HistoryMark = serde_json::from_value(meta["older"].clone()).unwrap();
        let first = page(Some(&stream), &mark, one_turn()).value();
        assert_eq!(first["updates"].as_array().unwrap().len(), 2);
        assert_eq!(first["complete"], true);
        let next: HistoryMark = serde_json::from_value(first["older"].clone()).unwrap();
        let last = page(Some(&stream), &next, one_turn()).value();
        assert_eq!(
            last,
            json!({ "updates": last["updates"].clone(), "complete": true })
        );
        assert_eq!(last["updates"][0]["sessionUpdate"], "user_message_chunk");
    }

    /// The oldest notes dropped since leave a mark where it was; what they said is truly gone.
    #[test]
    fn a_mark_stands_while_older_notes_are_dropped() {
        let mut stream = turns(3);
        let book = stream.book().unwrap();
        let meta = older_of(stream.epoch(), book, 4);
        let mark: HistoryMark = serde_json::from_value(meta["older"].clone()).unwrap();
        stream.shed();
        stream.shed();
        let left = page(
            Some(&stream),
            &mark,
            Bounds {
                turns: 9,
                ..one_turn()
            },
        )
        .value();
        assert_eq!(left["complete"], false);
        assert_eq!(left["older"], Value::Null);
        let ids: Vec<&Value> = (left["updates"].as_array().unwrap().iter())
            .map(|update| &update["messageId"])
            .collect();
        assert_eq!(ids, [&json!("m1"), &json!("m1")]);
    }

    #[test]
    fn a_mark_into_another_book_or_epoch_or_past_the_end_is_expired() {
        let stream = turns(1);
        let expired = Json::from(json!({ "complete": false, "updates": [], "expired": true }));
        let other_book = HistoryMark::new(stream.epoch().clone(), 2, 0).unwrap();
        assert_eq!(page(Some(&stream), &other_book, one_turn()), expired);
        let other_epoch = HistoryMark::new(epoch_of(5, 5), 1, 0).unwrap();
        assert_eq!(page(Some(&stream), &other_epoch, one_turn()), expired);
        let past = HistoryMark::new(stream.epoch().clone(), 1, 3).unwrap();
        assert_eq!(page(Some(&stream), &past, one_turn()), expired);
        assert_eq!(page(None, &past, one_turn()), expired);
    }
}
