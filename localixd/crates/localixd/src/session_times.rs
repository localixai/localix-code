//! Last activity timestamps read from the tails of a harness's session files
//! (`ReadCall::SessionTimes`): when a harness's `session/list` follows file modification time and
//! metadata writes without timestamps push old sessions to the top, the daemon reads the last line
//! carrying a valid ISO 8601 timestamp at the field path declared on the harness's `turns`.

use std::collections::{BTreeMap, BTreeSet};
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::time::Duration;

use localixd_core::SessionTimesAsk;
use localixd_core::index::valid_timestamp;
use localixd_fs::session::Opened;
use serde_json::Value;

/// How many bytes from the end of each session file are scanned for the last activity timestamp.
const TAIL_BYTES: u64 = 64 * 1024;
/// Maximum directory nesting walked under `sessions_dir`.
const MAX_DEPTH: usize = 5;
/// Maximum filesystem entries examined in one `SessionTimes` walk (S6).
const MAX_ENTRIES: usize = 50_000;
/// Overall deadline for one batch of tail reads (S6).
pub const DEADLINE: Duration = Duration::from_secs(5);

/// Reads the last valid activity timestamp for each requested session found under `ask.root`.
#[must_use]
pub fn read(ask: &SessionTimesAsk) -> BTreeMap<String, String> {
    if ask.sessions.is_empty() || ask.field.is_empty() {
        return BTreeMap::new();
    }
    let wanted: BTreeSet<&str> = ask.sessions.iter().map(String::as_str).collect();
    let files = locate_files(Path::new(&ask.root), &wanted);
    let mut out = BTreeMap::new();
    for (id, path) in files {
        if let Some(ts) = tail_timestamp(&path, &ask.field) {
            out.insert(id, ts);
        }
    }
    out
}

/// Finds each requested session's `.jsonl` file under `root`, skipping symlinks and subagent
/// folders. Prefers an exact `<session_id>.jsonl` file stem, falling back to substring match for
/// harnesses that prefix filenames (e.g. `rollout-...-<id>.jsonl`).
fn locate_files(root: &Path, wanted: &BTreeSet<&str>) -> BTreeMap<String, PathBuf> {
    let mut matched = BTreeMap::new();
    let mut extras: Vec<(String, PathBuf)> = Vec::new();
    let mut stack = vec![(root.to_path_buf(), 0_usize)];
    let mut visited = 0_usize;
    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            visited = visited.saturating_add(1);
            if visited > MAX_ENTRIES {
                break;
            }
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            let path = entry.path();
            if kind.is_dir() {
                if depth < MAX_DEPTH && path.file_name() != Some(OsStr::new("subagents")) {
                    stack.push((path, depth + 1));
                }
                continue;
            }
            if !kind.is_file() || path.extension() != Some(OsStr::new("jsonl")) {
                continue;
            }
            let Some(stem) = path.file_stem().and_then(OsStr::to_str) else {
                continue;
            };
            if wanted.contains(stem) {
                matched.entry(stem.to_owned()).or_insert(path);
            } else {
                extras.push((stem.to_owned(), path));
            }
        }
        if visited > MAX_ENTRIES || matched.len() == wanted.len() {
            break;
        }
    }
    if matched.len() < wanted.len() {
        for &id in wanted {
            if matched.contains_key(id) {
                continue;
            }
            if let Some((_, path)) = extras.iter().find(|(stem, _)| stem.contains(id)) {
                matched.insert(id.to_owned(), path.clone());
            }
        }
    }
    matched
}

/// Reads up to the last [`TAIL_BYTES`] of `path` and returns the last JSON line's valid timestamp
/// at `field`, skipping trailing lines that carry none.
fn tail_timestamp(path: &Path, field: &[String]) -> Option<String> {
    let opened = Opened::open(path).ok()??;
    let size = opened.identity().size;
    let start = size.saturating_sub(TAIL_BYTES);
    let len = usize::try_from(size.saturating_sub(start)).ok()?;
    if len == 0 {
        return None;
    }
    let mut buf = vec![0_u8; len];
    let mut filled = 0_usize;
    while filled < len {
        let offset = start.saturating_add(u64::try_from(filled).ok()?);
        let chunk = buf.get_mut(filled..)?;
        let got = opened.read_at(offset, chunk).ok()?;
        if got == 0 {
            break;
        }
        filled = filled.saturating_add(got);
    }
    let slice = buf.get(..filled)?;
    let slice = if start > 0 {
        let first_nl = slice.iter().position(|&byte| byte == b'\n')?;
        slice.get(first_nl.saturating_add(1)..)?
    } else {
        slice
    };
    for line in slice.split(|&byte| byte == b'\n').rev() {
        let line = line.strip_suffix(b"\r").unwrap_or(line);
        if line.is_empty() {
            continue;
        }
        let Ok(value) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        if let Some(ts) = at(&value, field).and_then(Value::as_str)
            && valid_timestamp(ts)
        {
            return Some(ts.to_owned());
        }
    }
    None
}

fn at<'a>(value: &'a Value, path: &[String]) -> Option<&'a Value> {
    path.iter().try_fold(value, |here, key| match here {
        Value::Object(fields) => fields.get(key),
        Value::Array(items) => items.get(key.parse::<usize>().ok()?),
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => None,
    })
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "test code")]
mod tests {
    use super::*;
    use std::io::Write as _;

    #[test]
    fn skips_trailing_records_without_timestamp_and_ignores_subagents() {
        let dir = tempfile::tempdir().unwrap();
        let proj = dir.path().join("-Users-a-proj");
        std::fs::create_dir_all(proj.join("sess-1/subagents")).unwrap();
        let session = proj.join("sess-1.jsonl");
        let mut f = std::fs::File::create(&session).unwrap();
        writeln!(
            f,
            r#"{{"type":"user","timestamp":"2026-11-30T20:52:45.034Z"}}"#
        )
        .unwrap();
        writeln!(f, r#"{{"type":"cost-state","sessionId":"sess-1"}}"#).unwrap();
        writeln!(f, r#"{{"type":"api-request-route","sessionId":"sess-1"}}"#).unwrap();
        // Newer subagent file under subagents/ must not override parent session timestamp.
        std::fs::write(
            proj.join("sess-1/subagents/agent-sess-1.jsonl"),
            "{\"timestamp\":\"2026-12-18T10:00:00.000Z\"}\n",
        )
        .unwrap();

        let ask = SessionTimesAsk {
            root: dir.path().to_string_lossy().into_owned(),
            field: vec!["timestamp".to_owned()],
            sessions: vec!["sess-1".to_owned(), "missing".to_owned()],
        };
        let found = read(&ask);
        assert_eq!(
            found.get("sess-1").map(String::as_str),
            Some("2026-11-30T20:52:45.034Z")
        );
        assert!(!found.contains_key("missing"));
    }

    #[test]
    fn reads_tail_of_large_file_dropping_truncated_first_line() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("big.jsonl");
        let mut f = std::fs::File::create(&path).unwrap();
        let pad = "x".repeat(1000);
        for _ in 0..100 {
            writeln!(
                f,
                r#"{{"pad":"{pad}","timestamp":"2026-10-01T00:00:00.000Z"}}"#
            )
            .unwrap();
        }
        writeln!(
            f,
            r#"{{"type":"assistant","timestamp":"2026-12-10T12:34:56.789Z"}}"#
        )
        .unwrap();
        writeln!(f, r#"{{"type":"cost-state"}}"#).unwrap();

        let ask = SessionTimesAsk {
            root: dir.path().to_string_lossy().into_owned(),
            field: vec!["timestamp".to_owned()],
            sessions: vec!["big".to_owned()],
        };
        assert_eq!(
            read(&ask).get("big").map(String::as_str),
            Some("2026-12-10T12:34:56.789Z")
        );
    }
}
