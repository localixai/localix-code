//! Exact file replacement with actionable diagnostics (sans I/O, P1): when `old_text` is
//! ambiguous, reports up to 5 occurrence line numbers with context; when not found, locates the
//! closest matching snippet so the model can fix the call without an extra `read_file`.

use std::fmt::Write as _;

/// Maximum duplicate occurrences shown with snippets in an ambiguity diagnostic.
const MAX_AMBIGUOUS_SHOWN: usize = 5;
/// Maximum line numbers listed in an ambiguity diagnostic header (S6).
const MAX_AMBIGUOUS_NUMBERS: usize = 20;
/// Maximum lines shown in a nearest-match diagnostic snippet.
const MAX_NEAREST_LINES: usize = 16;

/// Replaces `old_text` with `new_text` in `content`.
///
/// # Errors
/// When `old_text` is empty, equals `new_text`, does not occur, or occurs more than once without
/// `replace_all`.
pub fn apply_edit(
    content: &str,
    old_text: &str,
    new_text: &str,
    replace_all: bool,
) -> Result<(String, usize), String> {
    if old_text.is_empty() {
        return Err("`old_text` must not be empty".to_owned());
    }
    if old_text == new_text {
        return Err("`old_text` and `new_text` are identical: nothing would change".to_owned());
    }
    let positions: Vec<usize> = content
        .match_indices(old_text)
        .map(|(idx, _)| idx)
        .collect();
    match positions.as_slice() {
        [] => Err(not_found_message(content, old_text)),
        [_single] => Ok((content.replacen(old_text, new_text, 1), 1)),
        many if replace_all => Ok((content.replace(old_text, new_text), many.len())),
        many => Err(ambiguous_message(content, many, old_text)),
    }
}

fn ambiguous_message(content: &str, positions: &[usize], old_text: &str) -> String {
    let lines: Vec<&str> = content.lines().collect();
    let mut start_lines = Vec::with_capacity(positions.len().min(MAX_AMBIGUOUS_NUMBERS));
    let mut cursor = 0_usize;
    let mut line_no = 0_usize;
    for &offset in positions.iter().take(MAX_AMBIGUOUS_NUMBERS) {
        if let Some(chunk) = content.get(cursor..offset) {
            line_no = line_no.saturating_add(chunk.matches('\n').count());
            cursor = offset;
        }
        start_lines.push(line_no);
    }
    let mut numbers: Vec<String> = start_lines
        .iter()
        .map(|&line| line.saturating_add(1).to_string())
        .collect();
    if positions.len() > MAX_AMBIGUOUS_NUMBERS {
        numbers.push("...".to_owned());
    }
    let mut out = format!(
        "`old_text` occurs {} times (at lines {}): include surrounding lines to make it unique, \
         or set `replace_all: true`:\n",
        positions.len(),
        numbers.join(", ")
    );
    let span = old_text.lines().count().max(1);
    for (idx, &start_line) in start_lines.iter().take(MAX_AMBIGUOUS_SHOWN).enumerate() {
        if idx > 0 {
            out.push_str("   ---\n");
        }
        let from = start_line.saturating_sub(1);
        let to = start_line.saturating_add(span).min(lines.len());
        for row in from..to {
            let text = lines.get(row).copied().unwrap_or_default();
            let _infallible = writeln!(out, "{:>6}\t{text}", row.saturating_add(1));
        }
    }
    if out.ends_with('\n') {
        let _popped = out.pop();
    }
    out
}

fn not_found_message(content: &str, old_text: &str) -> String {
    let file_lines: Vec<&str> = content.lines().collect();
    let pattern: Vec<&str> = old_text.lines().collect();
    let Some((best_start, matched_span)) = nearest(&file_lines, &pattern) else {
        return "`old_text` was not found in the file: call `read_file` and match it exactly"
            .to_owned();
    };
    let from = best_start.saturating_sub(1);
    let to = best_start
        .saturating_add(matched_span.min(MAX_NEAREST_LINES))
        .saturating_add(1)
        .min(file_lines.len());
    let mut out = String::from(
        "`old_text` was not found in the file. Closest matching lines (copy indentation and \
         punctuation exactly):\n",
    );
    for row in from..to {
        let text = file_lines.get(row).copied().unwrap_or_default();
        let _infallible = writeln!(out, "{:>6}\t{text}", row.saturating_add(1));
    }
    if out.ends_with('\n') {
        let _popped = out.pop();
    }
    out
}

/// Finds the start index in `lines` whose window shares the most trimmed-equal lines with
/// `pattern` (earliest wins ties); `None` when no line matches.
fn nearest(lines: &[&str], pattern: &[&str]) -> Option<(usize, usize)> {
    if lines.is_empty() || pattern.is_empty() {
        return None;
    }
    let span = pattern.len().min(lines.len());
    let last = lines.len().checked_sub(span)?;
    let mut best: Option<(usize, usize)> = None;
    for at in 0..=last {
        let run = lines.get(at..at.saturating_add(span)).unwrap_or_default();
        let score = run
            .iter()
            .zip(pattern)
            .filter(|(a, b)| a.trim() == b.trim() && !b.trim().is_empty())
            .count();
        if score == 0 {
            continue;
        }
        if best.is_none_or(|(best_score, _)| score > best_score) {
            best = Some((score, at));
        }
    }
    best.map(|(_, at)| (at, span))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "test code")]
mod tests {
    use super::*;

    #[test]
    fn replaces_single_and_all_and_rejects_noop() {
        let (out, n) = apply_edit("a\nb\nc\n", "b", "B", false).unwrap();
        assert_eq!((out, n), ("a\nB\nc\n".to_owned(), 1));

        let (out, n) = apply_edit("x y x", "x", "z", true).unwrap();
        assert_eq!((out, n), ("z y z".to_owned(), 2));

        let noop = apply_edit("same", "same", "same", false).unwrap_err();
        assert!(noop.contains("identical"));
    }

    #[test]
    fn ambiguous_error_reports_line_numbers_and_context() {
        let file = "fn a() {\n    call();\n}\nfn b() {\n    call();\n}\n";
        let err = apply_edit(file, "call();", "next();", false).unwrap_err();
        assert!(err.contains("2 times (at lines 2, 5)"));
        assert!(err.contains("fn a()"));
        assert!(err.contains("fn b()"));
    }

    #[test]
    fn miss_error_surfaces_closest_lines_when_indentation_differs() {
        let file = "fn main() {\n    let x = 1;\n    let y = 2;\n}\n";
        let err = apply_edit(file, "let x = 1;\nlet y = 99;", "let x = 2;", false).unwrap_err();
        assert!(err.contains("Closest matching lines"));
        assert!(err.contains("2\t    let x = 1;"));
    }

    #[test]
    fn ambiguous_error_caps_listed_line_numbers() {
        let file = "dup\n".repeat(40);
        let err = apply_edit(&file, "dup", "new", false).unwrap_err();
        assert!(err.contains("40 times"));
        assert!(err.contains(", ...)"), "{err}");
    }
}
