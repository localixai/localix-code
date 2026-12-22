//! One update as the daemon keeps it and sends it: its JSON, written once as it is numbered (or as
//! a replay gave it). The stream, the book and every watcher share that one text, so an update is
//! never read again on its way, but for the one kind each device is shown its own way (the
//! picker, [`Kind::Options`]).

use localixd_contracts::json::Json;
use localixd_contracts::meta::MetaKey;
use localixd_contracts::stream::Cursor;
use serde::Deserialize;
use serde_json::value::RawValue;
use serde_json::{Map, Value};

use super::kinds::Kind;

/// The end of a numbered update's text after its cursor: its `_meta`'s brace and its own.
const CLOSED: &str = "}}";

/// An update this short is as light as it gets.
const LIGHT: usize = 2 * 1024;

/// One kept update: a `session/update`'s params.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Note {
    json: Json,
    kind: Kind,
    /// How much of its text history tells, for a numbered one: all up to its cursor, the last
    /// thing written in it. Its place in the stream that sent it is nothing a replay would say.
    told: Option<usize>,
}

impl Note {
    /// An update as history has it: a replay's, or what the harness sent after its replay's end.
    pub(crate) fn of(note: &Value) -> Self {
        Self {
            json: note.into(),
            kind: Kind::of(&note["update"]),
            told: None,
        }
    }

    /// An update of the live stream at `cursor`, first seen at `at` (milliseconds since the Unix
    /// epoch): both stamped into its `_meta`, which is written last and the cursor last in it.
    pub(crate) fn numbered(mut note: Value, cursor: &Cursor, at: u64) -> Self {
        let kind = Kind::of(&note["update"]);
        let cursor = cursor.to_string();
        if let Some(fields) = note.as_object_mut() {
            let mut meta = match fields.shift_remove("_meta") {
                Some(Value::Object(meta)) => meta,
                Some(_) | None => Map::new(),
            };
            meta.shift_remove(MetaKey::Cursor.as_str());
            meta.insert(MetaKey::At.as_str().to_owned(), at.into());
            meta.insert(MetaKey::Cursor.as_str().to_owned(), cursor.as_str().into());
            fields.insert("_meta".to_owned(), Value::Object(meta));
        }
        let json = Json::from(note);
        // `,"<key>":"<cursor>"`, whose text needs no escape, before the two braces.
        let member = MetaKey::Cursor.as_str().len() + cursor.len() + r#","":"""#.len();
        let told = (json.as_str().len()).checked_sub(member + CLOSED.len());
        Self { json, kind, told }
    }

    /// The same, as one that came on a subagent's own session.
    pub(crate) fn of_subagent(self) -> Self {
        Self {
            kind: self.kind.of_subagent(),
            ..self
        }
    }

    pub(crate) const fn kind(&self) -> Kind {
        self.kind
    }

    /// The bytes it keeps.
    pub(crate) fn bytes(&self) -> usize {
        self.json.as_str().len()
    }

    /// The bytes history tells of it.
    pub(crate) fn told_bytes(&self) -> usize {
        self.told
            .map_or_else(|| self.bytes(), |told| told + CLOSED.len())
    }

    /// As it was sent, its cursor with it.
    pub(crate) const fn json(&self) -> &Json {
        &self.json
    }

    /// It without a step's heavy parts (`light.rs`); none where it has none to leave out.
    pub(crate) fn lighter(&self) -> Option<Self> {
        if self.bytes() <= LIGHT || !self.kind.of_step() {
            return None;
        }
        let mut note = self.json.value();
        if !super::light::lighten(note.get_mut("update")?) {
            return None;
        }
        let json = Json::from(note);
        // What is written after the update is the same, its cursor last.
        let told = (self.told).and_then(|told| {
            let after = self.json.as_str().len() - told;
            json.as_str().len().checked_sub(after)
        });
        Some(Self {
            json,
            kind: self.kind,
            told,
        })
    }

    /// The session it is of: the chat's, or a subagent's own.
    pub(crate) fn session(&self) -> Option<String> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Held {
            session_id: String,
        }
        let held: Held = serde_json::from_str(self.json.as_str()).ok()?;
        Some(held.session_id)
    }

    /// Its `update` alone.
    pub(crate) fn update(&self) -> Option<&RawValue> {
        #[derive(Deserialize)]
        struct Held<'a> {
            #[serde(borrow)]
            update: &'a RawValue,
        }
        let held: Held<'_> = serde_json::from_str(self.json.as_str()).ok()?;
        Some(held.update)
    }

    /// Its `update` alone, as a page of `chat`'s older history gives it: one of another session, a
    /// subagent's, names it in its own `_meta` (`ai.localix/session`).
    pub(crate) fn update_in(&self, chat: Option<&str>) -> Option<Box<RawValue>> {
        let update = self.update()?;
        let Some(other) = self
            .session()
            .filter(|of| chat.is_some_and(|chat| chat != of))
        else {
            return Some(update.to_owned());
        };
        let mut said: Value = serde_json::from_str(update.get()).ok()?;
        super::subagents::say(&mut said, MetaKey::Session, other.into());
        RawValue::from_string(said.to_string()).ok()
    }

    /// As history tells it: without its cursor (it keeps when it was first seen).
    pub(crate) fn told(&self) -> Json {
        self.told
            .and_then(|told| self.json.as_str().get(..told))
            .and_then(|told| Json::parse([told, CLOSED].concat()).ok())
            .unwrap_or_else(|| self.json.clone())
    }
}

#[cfg(test)]
impl Note {
    /// A note of exactly this text, a person's or the agent's: what a history's sizes and turns
    /// are tested with.
    pub(crate) fn sized(text: &str, person: bool) -> Self {
        let kind = if person {
            Kind::UserMessage
        } else {
            Kind::AgentMessage
        };
        let json = Json::parse(text.to_owned()).unwrap();
        Self {
            json,
            kind,
            told: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sessions::streams::epoch_of;
    use serde_json::json;

    fn cursor(seq: u64) -> Cursor {
        Cursor::new(epoch_of(1, 2), seq).unwrap()
    }

    #[test]
    fn a_numbered_update_says_its_cursor_and_history_does_not() {
        let update = json!({ "sessionUpdate": "agent_message_chunk", "content": { "type": "text", "text": "a }} b" } });
        let note = json!({ "_meta": { "traceparent": "t" }, "sessionId": "s", "update": update });
        let kept = Note::numbered(note, &cursor(7), 5);
        let at = cursor(7).to_string();
        assert_eq!(kept.kind(), Kind::AgentMessageChunk);
        assert_eq!(
            kept.json().value(),
            json!({ "sessionId": "s", "update": update, "_meta": {
                "traceparent": "t", "ai.localix/at": 5, "ai.localix/cursor": at } })
        );
        let told = kept.told();
        assert_eq!(
            told.value(),
            json!({ "sessionId": "s", "update": update, "_meta": { "traceparent": "t", "ai.localix/at": 5 } })
        );
        assert_eq!(told.as_str().len(), kept.told_bytes());
        assert!(kept.bytes() > kept.told_bytes());
    }

    /// A harness's own words are never taken for the cursor, wherever they say its key.
    #[test]
    fn what_an_update_says_is_history_whole() {
        let update = json!({ "sessionUpdate": "tool_call_update", "rawInput": { "ai.localix/cursor": "x:1" } });
        let replayed = json!({ "sessionId": "s", "update": update });
        let kept = Note::of(&replayed);
        assert_eq!(kept.told().value(), replayed);
        assert_eq!(kept.bytes(), kept.told_bytes());
        let live = Note::numbered(replayed, &cursor(u64::from(u32::MAX)), 0);
        assert_eq!(live.told().value()["update"], update);
    }
}
