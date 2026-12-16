//! A terminal's frames as a trace is compared. A program's output reaches a client as frames
//! (`_ai.localix/terminals/frame`), each the rows that changed since the one before; how many
//! frames carry a stretch of output is the frame timer's and the machine's speed, not the
//! contract: an echo and the program's answer to it come as two frames on one run and as one on
//! the next. So a run of partial frames of one terminal, with nothing between them, is compared
//! as the one frame it adds up to: its rows by their place, the later frame's where both name
//! one, and the cursor, the scroll and the rest as the last frame says them. A whole frame
//! (`full`) starts a stretch and is never folded into the one before; frames whose style tables
//! differ are left apart, since a row's spans point into its own frame's table.

use serde_json::Value;

const FRAME: &str = "_ai.localix/terminals/frame";

/// The frame's params when `line` is a daemon's frame notification.
fn frame(line: &Value) -> Option<&serde_json::Map<String, Value>> {
    let message = line.get("msg")?;
    (line.get("dir")? == "from-daemon" && message.get("method")? == FRAME)
        .then(|| message.get("params")?.as_object())
        .flatten()
}

/// Whether `later` continues `earlier`: a partial frame of the same terminal, drawn with the
/// same styles.
fn continues(earlier: &Value, later: &Value) -> bool {
    let (Some(before), Some(after)) = (frame(earlier), frame(later)) else {
        return false;
    };
    after.get("full") == Some(&Value::Bool(false))
        && before.get("terminalId") == after.get("terminalId")
        && before.get("styles") == after.get("styles")
}

/// `earlier` with what `later` changed: every field as the later frame says it, the rows of both
/// by their place (`y`), the later frame's where both name one; `full` stays the earlier's.
fn fold(earlier: &mut Value, later: &Value) {
    let Some(after) = frame(later).cloned() else {
        return;
    };
    let Some(before) = earlier
        .pointer_mut("/msg/params")
        .and_then(Value::as_object_mut)
    else {
        return;
    };
    let place = |row: &Value| row.get("y").and_then(Value::as_i64);
    let mut rows = match before.get("lines") {
        Some(Value::Array(rows)) => rows.clone(),
        _ => Vec::new(),
    };
    for row in after
        .get("lines")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        rows.retain(|kept| place(kept) != place(row));
        rows.push(row.clone());
    }
    rows.sort_by_key(place);
    for (key, value) in after {
        if key != "full" && key != "lines" {
            before.insert(key, value);
        }
    }
    before.insert("lines".to_owned(), Value::Array(rows));
}

/// The lines of a trace with each run of a terminal's partial frames folded into one; a line
/// that is not JSON is kept as it is.
pub(crate) fn folded(lines: &str) -> Vec<String> {
    // Each line as read, or as written when it is not JSON.
    let mut out: Vec<Result<Value, String>> = Vec::new();
    for line in lines.lines() {
        let read = serde_json::from_str::<Value>(line).map_err(|_not_json| line.to_owned());
        if let (Some(Ok(last)), Ok(next)) = (out.last_mut(), &read)
            && continues(last, next)
        {
            fold(last, next);
        } else {
            out.push(read);
        }
    }
    (out.into_iter())
        .map(|line| line.map_or_else(|written| written, |read| read.to_string()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::folded;
    use serde_json::{Value, json};

    fn shown(terminal: &str, full: bool, rows: &[(i64, &str)], cursor: i64) -> String {
        let lines: Vec<Value> = (rows.iter())
            .map(|(y, text)| json!({ "y": y, "spans": [{ "text": text, "x": 0 }] }))
            .collect();
        let params = json!({ "terminalId": terminal, "full": full, "lines": lines,
            "cursor": { "y": cursor }, "styles": [] });
        json!({ "dir": "from-daemon", "msg": { "method": super::FRAME, "params": params } })
            .to_string()
    }

    fn joined(lines: &[String]) -> String {
        lines.join("\n")
    }

    #[test]
    fn an_echo_and_an_answer_read_the_same_as_two_frames_or_one() {
        let apart = [
            shown("t", false, &[(1, "Code: 1357")], 2),
            shown("t", false, &[(3, "signed in")], 4),
        ];
        let together = [shown("t", false, &[(1, "Code: 1357"), (3, "signed in")], 4)];
        assert_eq!(folded(&joined(&apart)), folded(&joined(&together)));
        assert_eq!(folded(&joined(&apart)).len(), 1);
    }

    #[test]
    fn a_row_drawn_twice_is_the_later_drawing() {
        let twice = [
            shown("t", false, &[(1, "Code: ")], 1),
            shown("t", false, &[(1, "Code: 1357")], 2),
        ];
        let once = [shown("t", false, &[(1, "Code: 1357")], 2)];
        assert_eq!(folded(&joined(&twice)), folded(&joined(&once)));
    }

    #[test]
    fn what_is_not_one_stretch_stays_apart() {
        let answer = json!({ "dir": "from-daemon", "msg": { "id": 3, "result": {} } }).to_string();
        // A message between two frames, another terminal's frame, and a whole frame each end
        // the stretch before them.
        let between = [
            shown("t", false, &[(1, "a")], 1),
            answer,
            shown("t", false, &[(2, "b")], 2),
        ];
        assert_eq!(folded(&joined(&between)).len(), 3);
        let other = [
            shown("t", false, &[(1, "a")], 1),
            shown("u", false, &[(1, "b")], 1),
        ];
        assert_eq!(folded(&joined(&other)).len(), 2);
        let whole = [
            shown("t", false, &[(1, "a")], 1),
            shown("t", true, &[(0, "x"), (1, "a")], 1),
        ];
        assert_eq!(folded(&joined(&whole)).len(), 2);
    }

    #[test]
    fn a_whole_frame_takes_the_partial_ones_after_it_and_stays_whole() {
        let run = [
            shown("t", true, &[(0, "$ login"), (1, "Code: ")], 1),
            shown("t", false, &[(1, "Code: 1357")], 2),
        ];
        let lines = folded(&joined(&run));
        assert_eq!(lines.len(), 1);
        let line: Value = serde_json::from_str(&lines[0]).unwrap();
        assert_eq!(line["msg"]["params"]["full"], json!(true));
        assert_eq!(
            line["msg"]["params"]["lines"][1]["spans"][0]["text"],
            json!("Code: 1357")
        );
        assert_eq!(line["msg"]["params"]["cursor"]["y"], json!(2));
    }
}
