//! A message's text as a trace is compared. The daemon sends what an agent says as it is said, and
//! pieces that follow each other too soon as one (`crates/core/src/sessions/merge.rs`), so into
//! how many chunks a stretch of text was cut is the machine's speed, not the contract. A run of
//! chunks of one message, with nothing between them, is one chunk of all its text, with the
//! cursor and the moment of the last.

use serde_json::Value;

use crate::trace::Direction;

/// The chunk's `update` when `message` is a notification of a plain text chunk.
fn chunk(message: &Value) -> Option<&Value> {
    let update = message.pointer("/params/update")?;
    let kind = update.get("sessionUpdate")?.as_str()?;
    let text = message.get("method")? == "session/update"
        && matches!(
            kind,
            "user_message_chunk" | "agent_message_chunk" | "agent_thought_chunk"
        )
        && update.pointer("/content/type")? == "text"
        && update.pointer("/content/text")?.is_string();
    text.then_some(update)
}

/// Whether `later` goes on where `earlier` ended: the same kind of chunk of the same message of
/// the same session, alike in all but its text.
fn continues(earlier: &Value, later: &Value) -> bool {
    let (Some(before), Some(after)) = (chunk(earlier), chunk(later)) else {
        return false;
    };
    let same = |pointer: &str| before.pointer(pointer) == after.pointer(pointer);
    same("/sessionUpdate")
        && same("/messageId")
        && same("/_meta")
        && same("/content/annotations")
        && earlier.pointer("/params/sessionId") == later.pointer("/params/sessionId")
}

/// The messages with each run of a message's chunks joined into one.
pub(crate) fn joined(messages: &[(Direction, Value)]) -> Vec<(Direction, Value)> {
    let mut out: Vec<(Direction, Value)> = Vec::with_capacity(messages.len());
    for (direction, message) in messages {
        if *direction == Direction::FromDaemon
            && let Some((Direction::FromDaemon, last)) = out.last_mut()
            && continues(last, message)
        {
            let text = |message: &Value| {
                let text = message.pointer("/params/update/content/text");
                text.and_then(Value::as_str).unwrap_or_default().to_owned()
            };
            let whole = text(last) + &text(message);
            last.clone_from(message);
            if let Some(said) = last.pointer_mut("/params/update/content/text") {
                *said = whole.into();
            }
            continue;
        }
        out.push((*direction, message.clone()));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::joined;
    use crate::trace::Direction;
    use serde_json::{Value, json};

    fn chunk(message: &str, text: &str, cursor: &str) -> (Direction, Value) {
        let update = json!({ "sessionUpdate": "agent_message_chunk", "messageId": message,
            "content": { "type": "text", "text": text } });
        let params = json!({ "sessionId": "s", "update": update,
            "_meta": { "ai.localix/cursor": cursor } });
        let message = json!({ "jsonrpc": "2.0", "method": "session/update", "params": params });
        (Direction::FromDaemon, message)
    }

    #[test]
    fn a_text_reads_the_same_in_three_chunks_or_one() {
        let apart = [
            chunk("m", "ac", "e:1"),
            chunk("m", "ce", "e:2"),
            chunk("m", "pt", "e:3"),
        ];
        assert_eq!(joined(&apart), [chunk("m", "accept", "e:3")]);
    }

    #[test]
    fn another_message_or_anything_between_ends_a_text() {
        let other = [chunk("m", "a", "e:1"), chunk("n", "b", "e:2")];
        assert_eq!(joined(&other), other);
        let answer = (Direction::FromDaemon, json!({ "id": 3, "result": {} }));
        let between = [chunk("m", "a", "e:1"), answer, chunk("m", "b", "e:2")];
        assert_eq!(joined(&between), between);
        let asked = (Direction::ToDaemon, chunk("m", "a", "e:1").1);
        let ways = [asked, chunk("m", "b", "e:2")];
        assert_eq!(joined(&ways), ways);
    }
}
