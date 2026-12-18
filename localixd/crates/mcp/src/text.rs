//! Pure path, project-matching, file-line and output-truncation helpers for MCP computer tools
//! (sans I/O, P1).

use std::fmt::Write as _;

pub use crate::edit::apply_edit;

/// How many bytes of the start of output are kept when truncating terminal reads.
pub const OUTPUT_HEAD_BYTES: usize = 24 * 1024;
/// How many bytes of the end of output are kept when truncating terminal reads.
pub const OUTPUT_TAIL_BYTES: usize = 24 * 1024;

/// A candidate project returned by `_ai.localix/projects/list` for pure name/path matching.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProjectCandidate {
    /// Absolute project root path.
    pub path: String,
    /// Project display name (typically the root folder basename).
    pub name: String,
}

/// Resolves a user-supplied POSIX path against `base` (the active working directory) and `home`:
/// `~` and `~/sub` expand against `home`, `/abs` is absolute, and relative paths resolve against
/// `base` (falling back to `home`). Normalizes `.` and `..` without touching the filesystem.
///
/// # Errors
/// When `raw` is empty or contains NUL, or when a relative/`~` path lacks the needed base folder.
pub fn resolve_path(raw: &str, base: Option<&str>, home: Option<&str>) -> Result<String, String> {
    if raw.is_empty() {
        return Err("path must not be empty".to_owned());
    }
    if raw.contains('\0') {
        return Err("path must not contain NUL bytes".to_owned());
    }
    let joined = if raw == "~" {
        need_dir(home, "home")?.to_owned()
    } else if let Some(rest) = raw.strip_prefix("~/") {
        format!("{}/{rest}", need_dir(home, "home")?.trim_end_matches('/'))
    } else if raw.starts_with('/') {
        raw.to_owned()
    } else {
        let root = base
            .filter(|dir| !dir.is_empty())
            .or_else(|| home.filter(|dir| !dir.is_empty()))
            .ok_or_else(|| {
                "no active working directory or home directory: call `workspace(action=\"use\")` \
                 or pass an absolute path"
                    .to_owned()
            })?;
        format!("{}/{raw}", root.trim_end_matches('/'))
    };
    Ok(normalize_posix(&joined))
}

fn need_dir<'a>(dir: Option<&'a str>, kind: &str) -> Result<&'a str, String> {
    dir.filter(|path| !path.is_empty()).ok_or_else(|| {
        format!("the computer did not report a {kind} directory: pass an absolute path")
    })
}

/// Normalizes a POSIX absolute path, collapsing `.` and `..` segments.
#[must_use]
pub fn normalize_posix(path: &str) -> String {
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

/// Displays `abs` relative to `base` when it lies inside `base` (`.` for `base` itself), else as
/// the full absolute path.
#[must_use]
pub fn shown_path(abs: &str, base: Option<&str>) -> String {
    let abs = trim_slash(abs);
    let Some(base) = base.map(trim_slash).filter(|dir| !dir.is_empty()) else {
        return abs.to_owned();
    };
    if abs == base {
        return ".".to_owned();
    }
    if base == "/" {
        return abs.strip_prefix('/').unwrap_or(abs).to_owned();
    }
    if let Some(rest) = abs
        .strip_prefix(base)
        .and_then(|tail| tail.strip_prefix('/'))
    {
        return rest.to_owned();
    }
    abs.to_owned()
}

fn trim_slash(path: &str) -> &str {
    if path == "/" {
        "/"
    } else {
        path.trim_end_matches('/')
    }
}

/// Matches a project selector (`query`) against `projects` in 4 priority tiers:
/// 1. exact normalized path; 2. exact name; 3. ASCII case-insensitive name; 4. path suffix.
///
/// # Errors
/// When no project matches, or when multiple projects match ambiguously.
pub fn match_project<'a>(
    query: &str,
    projects: &'a [ProjectCandidate],
) -> Result<&'a ProjectCandidate, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Err("`project` must not be empty".to_owned());
    }
    if trimmed.starts_with('/') {
        let wanted = normalize_posix(trimmed);
        if let Some(exact) = projects.iter().find(|p| normalize_posix(&p.path) == wanted) {
            return Ok(exact);
        }
    }
    let exact_name: Vec<&ProjectCandidate> =
        projects.iter().filter(|p| p.name == trimmed).collect();
    if let Some(result) = pick_unique(trimmed, &exact_name) {
        return result;
    }
    let ci_name: Vec<&ProjectCandidate> = projects
        .iter()
        .filter(|p| p.name.eq_ignore_ascii_case(trimmed))
        .collect();
    if let Some(result) = pick_unique(trimmed, &ci_name) {
        return result;
    }
    let suffix = format!("/{}", trimmed.trim_matches('/'));
    let lower_suffix = suffix.to_ascii_lowercase();
    let by_suffix: Vec<&ProjectCandidate> = projects
        .iter()
        .filter(|p| p.path.to_ascii_lowercase().ends_with(&lower_suffix))
        .collect();
    if let Some(result) = pick_unique(trimmed, &by_suffix) {
        return result;
    }
    if projects.is_empty() {
        return Err(format!(
            "no project matches `{trimmed}` (no projects are listed yet on this computer; pass \
             `path` to open a directory directly)"
        ));
    }
    let available: Vec<String> = projects
        .iter()
        .map(|p| format!("{} ({})", p.name, p.path))
        .collect();
    Err(format!(
        "no project matches `{trimmed}`; available projects: {}",
        available.join(", ")
    ))
}

fn pick_unique<'a>(
    query: &str,
    found: &[&'a ProjectCandidate],
) -> Option<Result<&'a ProjectCandidate, String>> {
    match found {
        [] => None,
        [one] => Some(Ok(*one)),
        many => {
            let list: Vec<String> = many
                .iter()
                .map(|p| format!("{} ({})", p.name, p.path))
                .collect();
            Some(Err(format!(
                "`{query}` matches several projects; pass the full path: {}",
                list.join(", ")
            )))
        }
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

/// Formats `text` as 1-indexed numbered lines from `offset` (1-based; 0 clamped to 1) up to
/// `limit` lines without allocating a line table for the whole file.
#[must_use]
pub fn format_lines(text: &str, offset: u64, limit: u64) -> String {
    let offset = offset.max(1);
    let start_idx = usize::try_from(offset.saturating_sub(1)).unwrap_or(usize::MAX);
    let take = usize::try_from(limit).unwrap_or(usize::MAX);
    let mut out = String::new();
    let mut total = 0_usize;
    let mut shown = 0_usize;
    for line in text.lines() {
        if total >= start_idx && shown < take {
            let number = offset.saturating_add(u64::try_from(shown).unwrap_or(0));
            let _infallible = writeln!(out, "{number:>6}\t{line}");
            shown = shown.saturating_add(1);
        }
        total = total.saturating_add(1);
    }
    if total == 0 {
        return "(empty file)".to_owned();
    }
    if start_idx >= total {
        return format!("(offset {offset} is past the end of the file, which has {total} lines)");
    }
    let remaining = total.saturating_sub(start_idx.saturating_add(shown));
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
#[allow(clippy::unwrap_used, reason = "test code")]
mod tests {
    use super::*;

    #[test]
    fn resolves_paths_against_active_base_and_home() {
        assert_eq!(
            resolve_path("src/main.rs", Some("/work/app"), Some("/home/a")).unwrap(),
            "/work/app/src/main.rs"
        );
        assert_eq!(
            resolve_path("~/notes.md", Some("/work/app"), Some("/home/a")).unwrap(),
            "/home/a/notes.md"
        );
        assert_eq!(
            resolve_path("notes.md", None, Some("/home/a")).unwrap(),
            "/home/a/notes.md"
        );
        assert_eq!(
            shown_path("/work/app/src/main.rs", Some("/work/app")),
            "src/main.rs"
        );
        assert_eq!(shown_path("/work/app", Some("/work/app")), ".");
        assert_eq!(shown_path("/etc/hosts", Some("/work/app")), "/etc/hosts");
    }

    #[test]
    fn matches_projects_and_reports_ambiguity() {
        let projects = vec![
            ProjectCandidate {
                path: "/work/a/api".to_owned(),
                name: "api".to_owned(),
            },
            ProjectCandidate {
                path: "/work/b/api".to_owned(),
                name: "api".to_owned(),
            },
            ProjectCandidate {
                path: "/work/localix-code".to_owned(),
                name: "localix-code".to_owned(),
            },
        ];
        assert_eq!(
            match_project("LOCALIX-CODE", &projects).unwrap().path,
            "/work/localix-code"
        );
        assert_eq!(
            match_project("b/api", &projects).unwrap().path,
            "/work/b/api"
        );
        assert_eq!(
            match_project("/work/a/api", &projects).unwrap().path,
            "/work/a/api"
        );
        let amb = match_project("api", &projects).unwrap_err();
        assert!(amb.contains("several projects"));
    }

    #[test]
    fn format_lines_clamps_zero_offset_and_streams_slices() {
        let text = "one\ntwo\nthree\nfour\n";
        assert_eq!(format_lines(text, 0, 2), format_lines(text, 1, 2));
        assert!(
            format_lines(text, 0, 2).starts_with("     1\tone\n     2\ttwo\n[... 2 more lines")
        );
        assert_eq!(format_lines("", 1, 10), "(empty file)");
    }
}
