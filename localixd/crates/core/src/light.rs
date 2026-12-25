//! A value without its heavy parts (LXD-055): what a client is shown of a step of a chat or of a
//! prompt that waits, whose whole stays with the daemon until a person opens it. A long text is
//! its beginning, a picture has no data; the bytes left out are counted.

use serde_json::Value;

/// The most bytes of one text that are kept: a glance at it, whole for most.
pub(crate) const GLANCE: usize = 4 * 1024;

/// Shortens every long text in `value`; the bytes left out.
pub(crate) fn each_text(value: &mut Value) -> usize {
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
pub(crate) fn shorten(value: &mut Value) -> usize {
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
