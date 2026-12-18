//! A harness's turn marks (`turns` of its definition, D1), as the core reads them: which line of
//! a session file begins a turn and which ends one, and why. Plain data the composition root makes
//! from the definition (R2), carried in [`Rules`](crate::sessions::Rules). A line matches a mark
//! when it has every field of `all` and none of `not`; an end is looked for before a beginning.

use localixd_contracts::meta::TurnStop;
use serde_json::Value;

use crate::sessions::Match;
use crate::usage::Path;

/// One mark: the fields a line has, the ones it must not have, where it names its turn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mark {
    /// Every field it has.
    pub all: Vec<Match>,
    /// Fields it must not have.
    pub not: Vec<Match>,
    /// Where the line names its turn, if anywhere.
    pub turn: Option<Path>,
}

/// A harness's turn marks.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TurnMarks {
    /// What begins a turn.
    pub began: Vec<Mark>,
    /// What ends one, and why.
    pub ended: Vec<(Mark, TurnStop)>,
    /// Where a line names the moment of real activity (ISO 8601), when given.
    pub activity: Option<Path>,
}

/// What one line said of the turn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Seen {
    /// A turn began, named by the harness when it names it.
    Began(Option<String>),
    /// A turn ended, and why.
    Ended(TurnStop, Option<String>),
}

/// The value at `path` in `value`: an object's key, or an array's index when the key is a number.
fn at<'a>(value: &'a Value, path: &[String]) -> Option<&'a Value> {
    path.iter().try_fold(value, |here, key| match here {
        Value::Object(fields) => fields.get(key),
        Value::Array(items) => items.get(key.parse::<usize>().ok()?),
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => None,
    })
}

/// A scalar as the text a mark's values are written in: a string as it is, a `true` or a number
/// by its JSON text; an object, an array or a null has none.
fn text_of(value: &Value) -> Option<String> {
    match value {
        Value::String(text) => Some(text.clone()),
        Value::Bool(_) | Value::Number(_) => Some(value.to_string()),
        Value::Null | Value::Array(_) | Value::Object(_) => None,
    }
}

fn has(line: &Value, field: &Match) -> bool {
    at(line, &field.field)
        .and_then(text_of)
        .is_some_and(|text| field.is.contains(&text))
}

fn matches(line: &Value, mark: &Mark) -> bool {
    mark.all.iter().all(|field| has(line, field)) && !mark.not.iter().any(|field| has(line, field))
}

fn turn_of(line: &Value, mark: &Mark) -> Option<String> {
    let path = mark.turn.as_ref()?;
    at(line, path)
        .and_then(text_of)
        .filter(|turn| !turn.is_empty())
}

impl TurnMarks {
    /// What `line`, one line of a session file, says of the turn; nothing for a line that is not
    /// a JSON object or matches no mark.
    #[must_use]
    pub fn seen(&self, line: &str) -> Option<Seen> {
        let line: Value = serde_json::from_str(line).ok()?;
        if !line.is_object() {
            return None;
        }
        if let Some((mark, stop)) = self.ended.iter().find(|(mark, _)| matches(&line, mark)) {
            return Some(Seen::Ended(*stop, turn_of(&line, mark)));
        }
        let mark = self.began.iter().find(|mark| matches(&line, mark))?;
        Some(Seen::Began(turn_of(&line, mark)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn field(path: &[&str], is: &[&str]) -> Match {
        Match {
            field: path.iter().map(|key| (*key).to_owned()).collect(),
            is: is.iter().map(|value| (*value).to_owned()).collect(),
        }
    }

    fn marks() -> TurnMarks {
        TurnMarks {
            began: vec![Mark {
                all: vec![field(&["type"], &["user"]), field(&["side"], &["false"])],
                not: vec![field(&["content", "0", "type"], &["tool_result"])],
                turn: Some(vec!["id".to_owned()]),
            }],
            ended: vec![(
                Mark {
                    all: vec![
                        field(&["type"], &["user"]),
                        field(&["content", "0", "text"], &["[stop]"]),
                    ],
                    not: vec![],
                    turn: None,
                },
                TurnStop::Cancelled,
            )],
            activity: None,
        }
    }

    #[test]
    fn a_line_is_read_by_its_fields_an_array_by_index_a_bool_by_its_text() {
        let marks = marks();
        let began =
            r#"{"type":"user","side":false,"id":"t1","content":[{"type":"text","text":"hi"}]}"#;
        assert_eq!(marks.seen(began), Some(Seen::Began(Some("t1".into()))));
        let tool = r#"{"type":"user","side":false,"content":[{"type":"tool_result"}]}"#;
        assert_eq!(marks.seen(tool), None, "a field it must not have");
        let stop = r#"{"type":"user","side":false,"content":[{"type":"text","text":"[stop]"}]}"#;
        assert_eq!(
            marks.seen(stop),
            Some(Seen::Ended(TurnStop::Cancelled, None)),
            "an end first"
        );
        let quoted = r#"{"type":"user","side":false,"content":[{"type":"text","text":"about [stop] here"}]}"#;
        assert_eq!(
            marks.seen(quoted),
            Some(Seen::Began(None)),
            "the whole text, never a part"
        );
        for other in ["not json", "[1]", r#"{"type":"user","side":"no"}"#, ""] {
            assert_eq!(marks.seen(other), None, "{other}");
        }
    }
}
