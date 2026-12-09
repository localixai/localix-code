//! The daemon's log lines read back: each line it wrote (`{at, level, event, ...fields}`, every
//! field a string, as `localixd`'s logger writes it) into a [`LogEntry::Line`], and anything else
//! in its file (a crash's message, a line cut by a full disk) into a [`LogEntry::Text`], as it is.
//! Pure, so `_ai.localix/daemon/logs` and `_ai.localix/daemon/log` read a line the same way and the
//! reading is tested without a file.
//!
//! An entry is bounded (S6): a line longer than [`LINE_MOST`] bytes is given as text, cut there,
//! so 2000 entries stay a few megabytes however long a line the daemon once wrote.

use std::collections::BTreeMap;

use localixd_contracts::ext::daemon::{LOG_ENTRY_BYTES, LogEntry, LogLevel};
use localixd_contracts::time::Timestamp;
use localixd_contracts::wire::Open;
use serde_json::Value;

/// The most bytes of one line read into an entry; a longer one is text, cut here.
pub const LINE_MOST: usize = LOG_ENTRY_BYTES;

/// One line of the log as an entry: the daemon's own read into its parts, anything else as text.
#[must_use]
pub fn entry(line: &str) -> LogEntry {
    if line.len() > LINE_MOST {
        return text(line);
    }
    let Ok(Value::Object(mut object)) = serde_json::from_str::<Value>(line) else {
        return text(line);
    };
    let level = object
        .remove("level")
        .and_then(|level| serde_json::from_value::<Open<LogLevel>>(level).ok());
    let event = match object.remove("event") {
        Some(Value::String(event)) => Some(event),
        _ => None,
    };
    let (Some(level), Some(event)) = (level, event) else {
        return text(line);
    };
    let at = object
        .remove("at")
        .and_then(|at| serde_json::from_value::<Timestamp>(at).ok());
    let fields: BTreeMap<String, String> = object
        .into_iter()
        .map(|(name, value)| match value {
            Value::String(value) => (name, value),
            // The daemon writes every field as a string; another's is kept as its JSON.
            Value::Null
            | Value::Bool(_)
            | Value::Number(_)
            | Value::Array(_)
            | Value::Object(_) => (name, value.to_string()),
        })
        .collect();
    LogEntry::Line {
        at,
        level,
        event,
        fields,
    }
}

/// `line` as text, cut to [`LINE_MOST`] bytes at a character's edge.
fn text(line: &str) -> LogEntry {
    let mut end = line.len().min(LINE_MOST);
    while !line.is_char_boundary(end) {
        end -= 1;
    }
    LogEntry::Text {
        text: line.get(..end).unwrap_or_default().to_owned(),
    }
}

/// Whether `entry` is wanted when lines of `least` and above are asked for: text always (no level
/// to judge it by), a line of a level this build does not know always, else by its level.
#[must_use]
pub fn wanted(entry: &LogEntry, least: Option<LogLevel>) -> bool {
    match (entry, least) {
        (_, None) | (LogEntry::Text { .. }, _) => true,
        (LogEntry::Line { level, .. }, Some(least)) => {
            level.get().is_none_or(|level| level.within(least))
        }
    }
}

/// The last `lines` entries of `texts` (the log's files, the oldest first, each its lines in
/// order) of `least` and above, the oldest first; blank lines are none.
#[must_use]
pub fn tail(texts: &[&str], lines: usize, least: Option<LogLevel>) -> Vec<LogEntry> {
    let mut entries: Vec<LogEntry> = texts
        .iter()
        .rev()
        .flat_map(|text| text.lines().rev())
        .filter(|line| !line.trim().is_empty())
        .map(entry)
        .filter(|entry| wanted(entry, least))
        .take(lines)
        .collect();
    entries.reverse();
    entries
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_the_daemon_wrote_is_read_into_its_parts() {
        let line = r#"{"at":"2026-12-08T10:00:00.000Z","level":"info","event":"socket.listening","path":"/s","n":3}"#;
        let LogEntry::Line {
            at,
            level,
            event,
            fields,
        } = entry(line)
        else {
            panic!("not a line");
        };
        assert_eq!(
            at.map(|at| at.as_str().to_owned()).as_deref(),
            Some("2026-12-08T10:00:00.000Z")
        );
        assert_eq!(level, LogLevel::Info);
        assert_eq!(event, "socket.listening");
        assert_eq!(fields.get("path").map(String::as_str), Some("/s"));
        assert_eq!(fields.get("n").map(String::as_str), Some("3"));
    }

    #[test]
    fn anything_else_is_text_and_a_long_line_is_cut() {
        assert_eq!(
            entry("thread 'main' panicked"),
            LogEntry::Text {
                text: "thread 'main' panicked".into()
            }
        );
        assert!(matches!(
            entry(r#"{"level":"info"}"#),
            LogEntry::Text { .. }
        ));
        let long = format!(
            r#"{{"level":"info","event":"e","x":"{}"}}"#,
            "é".repeat(LINE_MOST)
        );
        let LogEntry::Text { text } = entry(&long) else {
            panic!("a long line is text");
        };
        assert!(text.len() <= LINE_MOST && text.len() > LINE_MOST - 2);
    }

    #[test]
    fn the_tail_is_the_last_lines_of_a_level_oldest_first_across_files() {
        let older = "{\"level\":\"warn\",\"event\":\"a\"}\n{\"level\":\"debug\",\"event\":\"b\"}\n";
        let newer =
            "\n{\"level\":\"info\",\"event\":\"c\"}\nboom\n{\"level\":\"debug\",\"event\":\"d\"}\n";
        let events = |entries: Vec<LogEntry>| -> Vec<String> {
            entries
                .into_iter()
                .map(|entry| match entry {
                    LogEntry::Line { event, .. } => event,
                    LogEntry::Text { text } => text,
                })
                .collect()
        };
        assert_eq!(events(tail(&[older, newer], 3, None)), ["c", "boom", "d"]);
        assert_eq!(
            events(tail(&[older, newer], 10, Some(LogLevel::Info))),
            ["a", "c", "boom"]
        );
        assert_eq!(
            events(tail(&[older, newer], 1, Some(LogLevel::Warn))),
            ["boom"]
        );
        assert_eq!(tail(&[], 5, None), []);
    }
}
