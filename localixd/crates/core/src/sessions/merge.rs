//! Chunk merge: text goes to a session's clients at most every [`MERGE_MS`]. A chunk after a pause
//! goes at once, so the first word of an answer and each word of a slow one are seen as they are
//! said; those that follow sooner wait for that moment, and the adjacent ones of one message (same
//! kind, same `messageId`, plain text, no `_meta`) go as one update then. Anything else first
//! sends what waits, so nothing is ever reordered. One due moment at most per session, armed when
//! a chunk starts waiting and disarmed when it goes (E5): the merger only says so, the machine
//! arms it.

use localixd_contracts::time::Now;
use serde_json::Value;

use super::kinds::Kind;

/// How soon after text went more of it may go: under a frame at 60 Hz, so a person sees no
/// delay, while a harness that sends a word at a time sends an update a frame, not one a word.
pub(crate) const MERGE_MS: u64 = 12;

/// What a chunk merges by: its kind and its message.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Key {
    /// The session the chunk is of: a subagent's goes on the parent's stream under its own.
    session: Option<String>,
    kind: Kind,
    message: Option<String>,
}

/// The chunk waiting, with when it was first seen (`at`, wall milliseconds) and when it must go.
#[derive(Debug, Clone, PartialEq)]
struct Pending {
    note: Value,
    at: u64,
    key: Key,
    due: Now,
}

/// One session's merger.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Merger {
    pending: Option<Pending>,
    /// When text last went.
    sent: Option<Now>,
}

/// What an offer asks of the machine: these updates go now, in order; and the merger's due
/// moment, if a chunk now waits.
#[derive(Debug, Default, PartialEq)]
pub(crate) struct Offered {
    /// Updates to publish now, each with when it was first seen.
    pub(crate) out: Vec<(Value, u64)>,
    /// When the chunk now waiting must go; none when none waits.
    pub(crate) due: Option<Now>,
}

/// Whether `note` is a plain text chunk that can merge with adjacent chunks.
pub(crate) fn can_merge(note: &Value) -> bool {
    let Some(update) = note.get("update") else {
        return false;
    };
    let kind = Kind::of(update);
    if !kind.text_chunk() || note.get("_meta").is_some() || update.get("_meta").is_some() {
        return false;
    }
    let Some(content) = update.get("content").and_then(Value::as_object) else {
        return false;
    };
    content.keys().all(|key| key == "type" || key == "text")
        && content.get("type").and_then(Value::as_str) == Some("text")
        && content.get("text").is_some_and(Value::is_string)
}

/// The key a plain text chunk merges by, or none for an update merging could change.
fn key_of(note: &Value) -> Option<Key> {
    if !can_merge(note) {
        return None;
    }
    let update = note.get("update")?;
    Some(Key {
        session: note
            .get("sessionId")
            .and_then(Value::as_str)
            .map(str::to_owned),
        kind: Kind::of(update),
        message: update
            .get("messageId")
            .and_then(Value::as_str)
            .map(str::to_owned),
    })
}

impl Merger {
    /// Offers an update seen at `at` (wall milliseconds) at `now`; `ms` 0 sends each as it comes.
    pub(crate) fn offer(&mut self, note: Value, at: u64, now: Now, ms: u64) -> Offered {
        let key = if ms > 0 { key_of(&note) } else { None };
        if let (Some(key), Some(pending)) = (&key, self.pending.as_mut())
            && pending.key == *key
        {
            append(&mut pending.note, &note);
            return Offered {
                out: Vec::new(),
                due: Some(pending.due),
            };
        }
        let mut out = self.flush(now);
        let Some(key) = key else {
            out.push((note, at));
            return Offered { out, due: None };
        };
        let due = (self.sent).map(|sent| Now::from_millis(sent.as_millis().saturating_add(ms)));
        if let Some(due) = due.filter(|due| *due > now) {
            self.pending = Some(Pending { note, at, key, due });
            Offered {
                out,
                due: Some(due),
            }
        } else {
            self.sent = Some(now);
            out.push((note, at));
            Offered { out, due: None }
        }
    }

    /// What waits, to go now: before anything that must follow it (a question, a turn's end).
    pub(crate) fn flush(&mut self, now: Now) -> Vec<(Value, u64)> {
        let Some(pending) = self.pending.take() else {
            return Vec::new();
        };
        self.sent = Some(now);
        vec![(pending.note, pending.at)]
    }

    /// Whether it has nothing to remember: no chunk waits, and the next goes at once.
    pub(crate) fn at_rest(&self, now: Now, ms: u64) -> bool {
        self.pending.is_none()
            && (self.sent).is_none_or(|sent| sent.as_millis().saturating_add(ms) <= now.as_millis())
    }

    /// When the chunk waiting must go, if one waits.
    pub(crate) fn due(&self) -> Option<Now> {
        self.pending.as_ref().map(|pending| pending.due)
    }
}

/// `note` with the text of `next` (a chunk of the same message) after its own.
fn append(note: &mut Value, next: &Value) {
    let more = next
        .pointer("/update/content/text")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if let Some(Value::String(text)) = note.pointer_mut("/update/content/text") {
        text.push_str(more);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn chunk(kind: &str, message: &str, text: &str) -> Value {
        json!({ "sessionId": "s", "update": { "sessionUpdate": kind, "messageId": message, "content": { "type": "text", "text": text } } })
    }

    const NOW: Now = Now::from_millis(100);

    /// A merger whose last text went at [`NOW`].
    fn after_text() -> Merger {
        let mut merger = Merger::default();
        let first = merger.offer(chunk("agent_message_chunk", "m", "Hel"), 1, NOW, 12);
        let went = vec![(chunk("agent_message_chunk", "m", "Hel"), 1)];
        assert_eq!(
            first,
            Offered {
                out: went,
                due: None
            }
        );
        merger
    }

    #[test]
    fn the_first_chunk_goes_at_once_and_those_that_follow_as_one_after_the_wait() {
        let mut merger = after_text();
        let soon = Now::from_millis(104);
        let waits = merger.offer(chunk("agent_message_chunk", "m", "lo "), 2, soon, 12);
        assert_eq!(
            waits,
            Offered {
                out: vec![],
                due: Some(Now::from_millis(112))
            }
        );
        let more = merger.offer(chunk("agent_message_chunk", "m", "you"), 3, soon, 12);
        assert_eq!(more.out, Vec::new());
        let sent = merger.flush(Now::from_millis(112));
        assert_eq!(sent, vec![(chunk("agent_message_chunk", "m", "lo you"), 2)]);
        assert_eq!(merger.due(), None);
    }

    /// Each word of a model that says one a frame or slower is sent as it comes, and one that
    /// follows the wait's end waits for the next moment, so text never goes more often.
    #[test]
    fn text_goes_as_it_is_said_but_never_more_often_than_the_wait() {
        let mut merger = after_text();
        let word = |merger: &mut Merger, at: u64| {
            merger.offer(
                chunk("agent_message_chunk", "m", "w"),
                at,
                Now::from_millis(at),
                12,
            )
        };
        assert_eq!(word(&mut merger, 112).out.len(), 1);
        assert_eq!(word(&mut merger, 140).out.len(), 1);
        assert_eq!(word(&mut merger, 141).due, Some(Now::from_millis(152)));
        assert_eq!(merger.flush(Now::from_millis(152)).len(), 1);
        assert_eq!(word(&mut merger, 153).due, Some(Now::from_millis(164)));
        merger.flush(Now::from_millis(164));
        assert!(!merger.at_rest(Now::from_millis(175), 12));
        assert!(merger.at_rest(Now::from_millis(176), 12));
    }

    #[test]
    fn anything_else_sends_what_waits_first_so_nothing_is_reordered() {
        let mut merger = after_text();
        merger.offer(chunk("agent_message_chunk", "m", "a"), 1, NOW, 12);
        let other = merger.offer(chunk("agent_thought_chunk", "m", "t"), 2, NOW, 12);
        assert_eq!(other.out, vec![(chunk("agent_message_chunk", "m", "a"), 1)]);
        let tool = json!({ "sessionId": "s", "update": { "sessionUpdate": "tool_call_update", "toolCallId": "t" } });
        let after = merger.offer(tool.clone(), 3, NOW, 12);
        assert_eq!(
            after.out,
            vec![(chunk("agent_thought_chunk", "m", "t"), 2), (tool, 3)]
        );
        assert_eq!(after.due, None);
    }

    #[test]
    fn a_chunk_with_meta_or_more_than_text_or_another_message_is_not_merged() {
        let mut merger = after_text();
        merger.offer(chunk("agent_message_chunk", "m", "a"), 1, NOW, 12);
        let other_message = merger.offer(chunk("agent_message_chunk", "n", "b"), 2, NOW, 12);
        assert_eq!(other_message.out.len(), 1);
        let mut meta = chunk("agent_message_chunk", "n", "c");
        meta["update"]["_meta"] = json!({ "x": 1 });
        assert_eq!(merger.offer(meta, 3, NOW, 12).out.len(), 2);
        let mut image = chunk("agent_message_chunk", "n", "d");
        image["update"]["content"]["annotations"] = json!({});
        assert_eq!(merger.offer(image, 4, NOW, 12).out.len(), 1);
        assert_eq!(
            merger
                .offer(chunk("agent_message_chunk", "n", "e"), 5, NOW, 0)
                .out
                .len(),
            1
        );
    }
}
