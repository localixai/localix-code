//! Pure helpers for discovering, importing, capping, and formatting project instruction files
//! when switching workspaces (`use_workspace`), sans I/O (AGENTS.md R2, P1, D1).

use std::fmt::Write as _;

/// Built-in instruction filenames in priority order per directory (data file for D1).
const BUILT_IN_NAMES: &str = include_str!("../data/instructions.json");

/// Maximum bytes kept from a single instruction file before truncation.
pub const INSTRUCTION_FILE_LIMIT: usize = 16 * 1024;
/// Maximum bytes kept across all instruction files in one `use_workspace` response.
pub const INSTRUCTION_TOTAL_LIMIT: usize = 32 * 1024;
/// Maximum depth for `@path` file imports inside an instruction file.
pub const IMPORT_MAX_DEPTH: usize = 3;
/// Explicit notice shown when no instruction file exists along the workspace chain.
pub const NO_INSTRUCTIONS_NOTE: &str =
    "Instructions: none found (from repository root to working directory).";

/// Returns the candidate instruction filenames in priority order (first match per directory wins).
#[must_use]
pub fn candidate_names() -> Vec<String> {
    serde_json::from_str(BUILT_IN_NAMES).unwrap_or_default()
}

/// Returns the directories from `repo_root` down to `cwd` (shallowest first) when `cwd` is at or
/// inside `repo_root`; otherwise returns only `cwd`.
#[must_use]
pub fn dir_chain(repo_root: Option<&str>, cwd: &str) -> Vec<String> {
    let cwd = trim_trailing_slash(cwd);
    let Some(root) = repo_root.map(trim_trailing_slash).filter(|r| !r.is_empty()) else {
        return vec![cwd.to_owned()];
    };
    if cwd == root {
        return vec![cwd.to_owned()];
    }
    let suffix = if root == "/" {
        cwd.strip_prefix('/')
    } else {
        cwd.strip_prefix(root)
            .and_then(|rest| rest.strip_prefix('/'))
    };
    let Some(suffix) = suffix else {
        return vec![cwd.to_owned()];
    };
    let mut chain = vec![root.to_owned()];
    let mut current = root.to_owned();
    for segment in suffix.split('/').filter(|part| !part.is_empty()) {
        if !current.ends_with('/') {
            current.push('/');
        }
        current.push_str(segment);
        chain.push(current.clone());
    }
    chain
}

/// Extracts an `@path` import target from a single line (a line whose trimmed content starts with
/// `@` followed by a non-empty token with no whitespace).
#[must_use]
pub fn parse_import_target(line: &str) -> Option<&str> {
    line.trim()
        .strip_prefix('@')
        .filter(|target| !target.is_empty() && !target.contains(char::is_whitespace))
}

/// Cuts `text` to at most `limit` bytes on a valid UTF-8 character boundary.
#[must_use]
pub fn cut_utf8(text: &str, limit: usize) -> &str {
    let end = (0..=limit.min(text.len()))
        .rev()
        .find(|&at| text.is_char_boundary(at))
        .unwrap_or(0);
    text.get(..end).unwrap_or_default()
}

/// Formats one instruction file as a `<project_instructions>` block capped at `limit` bytes,
/// returning `(formatted_block, budget_bytes_consumed)` or `None` when `text` is blank.
#[must_use]
pub fn format_instruction_block(path: &str, text: &str, limit: usize) -> Option<(String, usize)> {
    let trimmed = text.trim();
    if trimmed.is_empty() || limit == 0 {
        return None;
    }
    let kept = cut_utf8(trimmed, limit);
    let omitted = trimmed.len().saturating_sub(kept.len());
    let mut block = String::new();
    let _infallible = writeln!(block, "<project_instructions path=\"{path}\">");
    block.push_str(kept);
    if omitted > 0 {
        let _infallible = write!(
            block,
            "\n[{omitted} more bytes not shown: call `read_file` on `{path}` for the rest]"
        );
    }
    block.push_str("\n</project_instructions>");
    Some((block, kept.len().min(limit)))
}

fn trim_trailing_slash(path: &str) -> &str {
    if path == "/" {
        "/"
    } else {
        path.trim_end_matches('/')
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "test code")]
mod tests {
    use super::*;

    #[test]
    fn loads_candidate_names_in_priority_order() {
        let names = candidate_names();
        assert_eq!(names.len(), 3);
        assert_eq!(names[0], "AGENTS.override.md");
        assert_eq!(names[1], "AGENTS.md");
    }

    #[test]
    fn builds_directory_chain_from_repo_root_to_cwd() {
        assert_eq!(
            dir_chain(Some("/work/repo"), "/work/repo/crates/mcp"),
            vec![
                "/work/repo".to_owned(),
                "/work/repo/crates".to_owned(),
                "/work/repo/crates/mcp".to_owned(),
            ]
        );
        assert_eq!(
            dir_chain(Some("/work/repo"), "/work/repo"),
            vec!["/work/repo".to_owned()]
        );
        assert_eq!(
            dir_chain(Some("/work/other"), "/work/repo"),
            vec!["/work/repo".to_owned()]
        );
        assert_eq!(
            dir_chain(None, "/work/repo/"),
            vec!["/work/repo".to_owned()]
        );
    }

    #[test]
    fn parses_import_lines_and_caps_on_utf8_boundaries() {
        assert_eq!(
            parse_import_target("  @docs/rules.md  "),
            Some("docs/rules.md")
        );
        assert_eq!(parse_import_target("@~/AGENTS.md"), Some("~/AGENTS.md"));
        assert_eq!(parse_import_target("@"), None);
        assert_eq!(parse_import_target("@a b"), None);
        assert_eq!(parse_import_target("plain @mention"), None);

        let body = "привет мир";
        let (block, used) = format_instruction_block("/repo/AGENTS.md", body, 7).unwrap();
        assert!(used <= 7);
        assert!(block.contains("<project_instructions path=\"/repo/AGENTS.md\">"));
        assert!(block.contains("more bytes not shown"));
        assert!(block.ends_with("</project_instructions>"));
    }
}
