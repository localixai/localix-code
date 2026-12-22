//! A step's update without its heavy parts (LXD-055). What an agent's tools give is most of a
//! long history's weight: pictures, and the output of commands, which a client shows folded and
//! a person rarely opens. A light update keeps what tells a step (its name, its state, the
//! places it touched, its diffs) and says how many bytes of the rest stay here
//! (`ai.localix/left`); the step is read whole when it is opened (`step.rs`).
//!
//! What the harness said twice is left out unmarked: a result given in the tool call's `content`
//! comes again as its `rawOutput`, a picture as large each time.

use localixd_contracts::meta::MetaKey;
use serde_json::{Map, Value};

/// The most bytes of one text a light update keeps: a glance at it, whole for most.
const GLANCE: usize = 4 * 1024;

/// Leaves the heavy parts of a step's `update` out; whether anything was.
pub(super) fn lighten(update: &mut Value) -> bool {
    let Some(fields) = update.as_object_mut() else {
        return false;
    };
    let mut left = 0;
    let twice = said_twice(fields);
    if twice {
        fields.shift_remove("rawOutput");
    }
    for key in ["title", "command"] {
        if let Some(text) = fields.get_mut(key) {
            left += shorten(text);
        }
    }
    // A terminal's output is read from its end.
    if let Some(output) = fields.get_mut("data") {
        left += keep_end(output);
    }
    if let Some(output) = (fields.get_mut("output")).and_then(|output| output.get_mut("data")) {
        left += keep_end(output);
    }
    for key in ["rawInput", "rawOutput"] {
        if let Some(value) = fields.get_mut(key) {
            left += each_text(value);
        }
    }
    match fields.get_mut("content") {
        // A tool call's whole content, or one chunk of it.
        Some(Value::Array(parts)) => left += parts.iter_mut().map(part).sum::<usize>(),
        Some(content) => left += part(content),
        None => {}
    }
    if left > 0 {
        mark(fields, left);
    }
    twice || left > 0
}

/// Whether its result is in its content too.
fn said_twice(fields: &Map<String, Value>) -> bool {
    let shown = (fields.get("content").and_then(Value::as_array)).is_some_and(|it| !it.is_empty());
    shown && fields.get("rawOutput").is_some_and(|raw| !raw.is_null())
}

/// One part of a tool call's content: a diff stays, as the turn's changes are counted from it.
fn part(part: &mut Value) -> usize {
    if part["type"] == "diff" {
        return 0;
    }
    each_text(part)
}

/// Shortens every long text in `value`; the bytes left out.
fn each_text(value: &mut Value) -> usize {
    match value {
        Value::String(_) => shorten(value),
        Value::Array(items) => items.iter_mut().map(each_text).sum(),
        Value::Object(fields) => {
            // A picture cut short is no picture: none of it is sent.
            let picture = matches!(
                fields.get("type").and_then(Value::as_str),
                Some("image" | "audio" | "base64")
            );
            fields
                .iter_mut()
                .map(|(key, value)| match value {
                    Value::String(data) if picture && key == "data" && data.len() > GLANCE => {
                        std::mem::take(data).len()
                    }
                    Value::Null
                    | Value::Bool(_)
                    | Value::Number(_)
                    | Value::String(_)
                    | Value::Array(_)
                    | Value::Object(_) => each_text(value),
                })
                .sum()
        }
        Value::Null | Value::Bool(_) | Value::Number(_) => 0,
    }
}

/// Keeps the head of a long text, cut between two characters; the bytes left out.
fn shorten(value: &mut Value) -> usize {
    let Value::String(text) = value else {
        return 0;
    };
    if text.len() <= GLANCE {
        return 0;
    }
    let cut = text.floor_char_boundary(GLANCE);
    let left = text.len() - cut;
    text.truncate(cut);
    text.shrink_to_fit();
    left
}

/// Keeps the end of a terminal's long output, base64: cut at a multiple of four, so it still
/// reads; the bytes left out.
fn keep_end(value: &mut Value) -> usize {
    let Value::String(text) = value else {
        return 0;
    };
    if text.len() <= GLANCE {
        return 0;
    }
    let cut = text.ceil_char_boundary((text.len() - GLANCE).next_multiple_of(4));
    *text = text.split_off(cut);
    cut
}

/// Says in the update's `_meta` how many bytes stay, those left out before with them.
fn mark(fields: &mut Map<String, Value>, left: usize) {
    let key = MetaKey::Left.as_str();
    let meta = fields.entry("_meta").or_insert_with(|| Map::new().into());
    if !meta.is_object() {
        *meta = Map::new().into();
    }
    let before = meta[key].as_u64().unwrap_or(0);
    let left = u64::try_from(left).unwrap_or(u64::MAX);
    meta[key] = before.saturating_add(left).into();
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn light(mut update: Value) -> Value {
        lighten(&mut update);
        update
    }

    #[test]
    fn a_picture_stays_and_what_was_said_twice_goes() {
        let data = "A".repeat(9_000);
        let step = json!({
            "sessionUpdate": "tool_call_update", "toolCallId": "t", "status": "completed",
            "content": [{ "type": "content", "content": { "type": "image", "mimeType": "image/png", "data": data } }],
            "rawOutput": [{ "type": "image", "source": { "type": "base64", "data": data } }],
            "_meta": { "ai.localix/place": { "turn": "1" } },
        });
        assert_eq!(
            light(step),
            json!({
                "sessionUpdate": "tool_call_update", "toolCallId": "t", "status": "completed",
                "content": [{ "type": "content", "content": { "type": "image", "mimeType": "image/png", "data": "" } }],
                "_meta": { "ai.localix/place": { "turn": "1" }, "ai.localix/left": 9_000 },
            })
        );
    }

    #[test]
    fn a_terminals_long_output_keeps_its_end_and_a_long_text_its_head() {
        let output = ["QUFB", &"QUJD".repeat(2_000), "REVG"].concat();
        let once =
            light(json!({ "sessionUpdate": "terminal_update", "output": { "data": output } }));
        assert_eq!(once["output"]["data"].as_str().map(str::len), Some(GLANCE));
        assert!(
            once["output"]["data"]
                .as_str()
                .unwrap()
                .ends_with("QUJDREVG")
        );
        assert_eq!(once["_meta"]["ai.localix/left"], 8_008 - 4_096);
        assert_eq!(light(once.clone()), once, "light already");
        let long = ["head", &"x".repeat(5_000)].concat();
        let text = light(json!({ "rawOutput": long }));
        assert!(text["rawOutput"].as_str().unwrap().starts_with("head"));
    }

    #[test]
    fn a_diff_a_short_step_and_a_text_of_wide_characters_are_whole() {
        let diff = json!({ "sessionUpdate": "tool_call_update", "content": [{ "type": "diff", "path": "a", "newText": "x".repeat(9_000) }] });
        assert_eq!(light(diff.clone()), diff);
        let short =
            json!({ "sessionUpdate": "tool_call_update", "title": "ls", "rawOutput": "done" });
        assert_eq!(light(short.clone()), short);
        let wide = light(json!({ "title": "я".repeat(4_000) }));
        assert_eq!(
            wide["title"].as_str().map(|title| title.chars().count()),
            Some(2_048)
        );
    }
}
