//! Pure path, file-line, edit and output-truncation helpers for MCP computer tools (sans I/O, P1).

use std::fmt::Write as _;

/// How many bytes of the start of command output are kept when truncating.
pub const OUTPUT_HEAD_BYTES: usize = 24 * 1024;
/// How many bytes of the end of command output are kept when truncating.
pub const OUTPUT_TAIL_BYTES: usize = 24 * 1024;

/// Resolves a user-supplied POSIX path against `home`: `~`, `~/sub`, relative paths and `.` / `..`
/// segments are normalized without touching the filesystem.
///
/// # Errors
/// When `raw` is empty or contains NUL, or when a relative path needs `home` and `home` is empty.
pub fn resolve_path(raw: &str, home: Option<&str>) -> Result<String, String> {
    if raw.is_empty() {
        return Err("path must not be empty".to_owned());
    }
    if raw.contains('\0') {
        return Err("path must not contain NUL bytes".to_owned());
    }
    let joined = if raw == "~" {
        need_home(home)?.to_owned()
    } else if let Some(rest) = raw.strip_prefix("~/") {
        format!("{}/{rest}", need_home(home)?.trim_end_matches('/'))
    } else if raw.starts_with('/') {
        raw.to_owned()
    } else {
        format!("{}/{raw}", need_home(home)?.trim_end_matches('/'))
    };
    Ok(normalize_posix(&joined))
}

fn need_home(home: Option<&str>) -> Result<&str, String> {
    home.filter(|h| !h.is_empty()).ok_or_else(|| {
        "the computer did not report a home directory: pass an absolute path".to_owned()
    })
}

fn normalize_posix(path: &str) -> String {
    let mut parts: Vec<&str> = Vec::new();
    for segment in path.split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                let _popped = parts.pop();
            }
            other => parts.push(other),
        }
    }
    if parts.is_empty() {
        "/".to_owned()
    } else {
        format!("/{}", parts.join("/"))
    }
}

/// Splits an absolute POSIX path into `(parent_dir, entry_name)`. Returns `None` for `/`.
#[must_use]
pub fn split_parent(abs_path: &str) -> Option<(String, String)> {
    let trimmed = abs_path.trim_end_matches('/');
    let (parent, name) = trimmed.rsplit_once('/')?;
    if name.is_empty() {
        return None;
    }
    let dir = if parent.is_empty() {
        "/".to_owned()
    } else {
        parent.to_owned()
    };
    Some((dir, name.to_owned()))
}

/// Formats `text` as 1-indexed numbered lines from `offset` (1-based) up to `limit` lines.
#[must_use]
pub fn format_lines(text: &str, offset: u64, limit: u64) -> String {
    let all: Vec<&str> = text.lines().collect();
    let total = u64::try_from(all.len()).unwrap_or(u64::MAX);
    if total == 0 {
        return "(empty file)".to_owned();
    }
    let start_idx = usize::try_from(offset.saturating_sub(1)).unwrap_or(usize::MAX);
    if start_idx >= all.len() {
        return format!("(offset {offset} is past the end of the file, which has {total} lines)");
    }
    let take = usize::try_from(limit).unwrap_or(usize::MAX);
    let slice = all.get(start_idx..).unwrap_or_default();
    let shown = slice.len().min(take);
    let mut out = String::new();
    for (idx, line) in slice.iter().take(shown).enumerate() {
        let number = offset.saturating_add(u64::try_from(idx).unwrap_or(0));
        let _infallible = writeln!(out, "{number:>6}\t{line}");
    }
    let remaining = slice.len().saturating_sub(shown);
    if remaining > 0 {
        let next = offset.saturating_add(u64::try_from(shown).unwrap_or(0));
        let _infallible = write!(
            out,
            "[... {remaining} more lines; read from offset {next} to continue ...]"
        );
    } else if out.ends_with('\n') {
        let _popped = out.pop();
    }
    out
}

/// Replaces `old_text` with `new_text` in `content`.
///
/// # Errors
/// When `old_text` is empty, does not occur, or occurs more than once without `replace_all`.
pub fn apply_edit(
    content: &str,
    old_text: &str,
    new_text: &str,
    replace_all: bool,
) -> Result<(String, usize), String> {
    if old_text.is_empty() {
        return Err("`old_text` must not be empty".to_owned());
    }
    let count = content.matches(old_text).count();
    if count == 0 {
        return Err(
            "`old_text` was not found in the file: read the file and match it exactly".to_owned(),
        );
    }
    if count > 1 && !replace_all {
        return Err(format!(
            "`old_text` occurs {count} times in the file: include more surrounding lines to make it unique, or set `replace_all: true`"
        ));
    }
    let updated = if replace_all {
        content.replace(old_text, new_text)
    } else {
        content.replacen(old_text, new_text, 1)
    };
    Ok((updated, count))
}

/// Keeps the first [`OUTPUT_HEAD_BYTES`] and last [`OUTPUT_TAIL_BYTES`] of `text` on UTF-8 char
/// boundaries, noting how many bytes were omitted in the middle.
#[must_use]
pub fn truncate_output(text: &str) -> String {
    let limit = OUTPUT_HEAD_BYTES.saturating_add(OUTPUT_TAIL_BYTES);
    if text.len() <= limit {
        return text.to_owned();
    }
    let mut head_end = OUTPUT_HEAD_BYTES.min(text.len());
    while head_end > 0 && !text.is_char_boundary(head_end) {
        head_end = head_end.saturating_sub(1);
    }
    let mut tail_start = text.len().saturating_sub(OUTPUT_TAIL_BYTES);
    while tail_start < text.len() && !text.is_char_boundary(tail_start) {
        tail_start = tail_start.saturating_add(1);
    }
    let head = text.get(..head_end).unwrap_or_default();
    let tail = text.get(tail_start..).unwrap_or_default();
    let omitted = tail_start.saturating_sub(head_end);
    format!("{head}\n[... {omitted} bytes omitted ...]\n{tail}")
}

/// The last non-blank line of `text`, cut to at most 200 characters for progress updates.
#[must_use]
pub fn last_non_empty_line(text: &str) -> String {
    text.lines()
        .rev()
        .find(|line| !line.trim().is_empty())
        .unwrap_or_default()
        .chars()
        .take(200)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_and_splits_paths() {
        assert_eq!(resolve_path("~", Some("/home/a")).unwrap(), "/home/a");
        assert_eq!(
            resolve_path("~/src/../README.md", Some("/home/a")).unwrap(),
            "/home/a/README.md"
        );
        assert_eq!(
            resolve_path("notes/todo.md", Some("/home/a/")).unwrap(),
            "/home/a/notes/todo.md"
        );
        assert_eq!(
            split_parent("/home/a/README.md"),
            Some(("/home/a".to_owned(), "README.md".to_owned()))
        );
        assert_eq!(
            split_parent("/etc"),
            Some(("/".to_owned(), "etc".to_owned()))
        );
        assert_eq!(split_parent("/"), None);
    }

    #[test]
    fn formats_lines_and_edits() {
        let out = format_lines("a\nb\nc\nd", 2, 2);
        assert!(out.contains("     2\tb\n     3\tc\n"));
        assert!(out.contains("1 more lines; read from offset 4"));

        let (edited, count) = apply_edit("x y x", "x", "z", true).unwrap();
        assert_eq!((edited, count), ("z y z".to_owned(), 2));
        assert!(apply_edit("x y x", "x", "z", false).is_err());
        assert!(apply_edit("x y", "missing", "z", false).is_err());
    }

    #[test]
    fn truncates_middle_on_utf8_boundaries() {
        let big = "я".repeat(40_000);
        let cut = truncate_output(&big);
        assert!(cut.contains("bytes omitted"));
        assert!(cut.len() < big.len());
    }
}
