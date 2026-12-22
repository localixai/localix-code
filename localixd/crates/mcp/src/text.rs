//! Pure output-truncation helpers for MCP computer tools (sans I/O, P1).

/// How many bytes of the start of output are kept when truncating terminal reads.
pub const OUTPUT_HEAD_BYTES: usize = 24 * 1024;
/// How many bytes of the end of output are kept when truncating terminal reads.
pub const OUTPUT_TAIL_BYTES: usize = 24 * 1024;

/// Keeps the first [`OUTPUT_HEAD_BYTES`] and last [`OUTPUT_TAIL_BYTES`] of `text` on UTF-8 char
/// boundaries, noting how many bytes were omitted in the middle.
#[must_use]
pub fn truncate_output(text: &str) -> String {
    let limit = OUTPUT_HEAD_BYTES.saturating_add(OUTPUT_TAIL_BYTES);
    if text.len() <= limit {
        return text.to_owned();
    }
    let head_end = text.floor_char_boundary(OUTPUT_HEAD_BYTES);
    let tail_start = text.ceil_char_boundary(text.len().saturating_sub(OUTPUT_TAIL_BYTES));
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
    fn long_output_is_cut_between_characters_at_both_ends() {
        // Two bytes a character between the ends, so each cut falls inside one.
        let text = format!("a{}b", "я".repeat(OUTPUT_HEAD_BYTES));
        let said = truncate_output(&text);
        let (head, rest) = said.split_once("\n[... ").unwrap_or_default();
        let (omitted, tail) = rest.split_once(" bytes omitted ...]\n").unwrap_or_default();
        assert_eq!(head.len(), OUTPUT_HEAD_BYTES - 1);
        assert_eq!(tail.len(), OUTPUT_TAIL_BYTES - 1);
        assert!(text.starts_with(head) && text.ends_with(tail));
        let kept = head.len() + tail.len();
        assert_eq!(omitted, (text.len() - kept).to_string());
    }
}
