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

/// Extracts an `@path` import target from a single line (a line whose trimmed content starts with
/// `@` followed by a non-empty token with no whitespace).
#[must_use]
pub fn parse_import_target(line: &str) -> Option<&str> {
    line.trim()
        .strip_prefix('@')
        .filter(|target| !target.is_empty() && !target.contains(char::is_whitespace))
}

/// Formats one instruction file as a `<project_instructions>` block capped at `limit` bytes,
/// returning `(formatted_block, budget_bytes_consumed)` or `None` when `text` is blank.
#[must_use]
pub fn format_instruction_block(path: &str, text: &str, limit: usize) -> Option<(String, usize)> {
    let trimmed = text.trim();
    if trimmed.is_empty() || limit == 0 {
        return None;
    }
    let kept = trimmed
        .get(..trimmed.floor_char_boundary(limit))
        .unwrap_or_default();
    let omitted = trimmed.len().saturating_sub(kept.len());
    let mut block = String::new();
    let _infallible = writeln!(block, "<project_instructions path=\"{path}\">");
    block.push_str(kept);
    if omitted > 0 {
        let _infallible = write!(
            block,
            "\n[{omitted} more bytes not shown: read `{path}` with `bash` for the rest]"
        );
    }
    block.push_str("\n</project_instructions>");
    Some((block, kept.len().min(limit)))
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
