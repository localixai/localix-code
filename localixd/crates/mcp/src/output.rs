//! Shell command output formatting (sans I/O, P1): collapses repeated consecutive lines, caps
//! oversized single lines, keeps an asymmetric head/tail window (more tail than head because
//! errors and summaries appear last), and formats structured `Key: value` command reports.

use std::collections::VecDeque;
use std::fmt::Write as _;

/// Head bytes kept for a command that exited 0.
pub const SHELL_HEAD_BYTES: usize = 16 * 1024;
/// Tail bytes kept for a command that exited 0.
pub const SHELL_TAIL_BYTES: usize = 32 * 1024;
/// Head bytes kept for a command that failed or timed out.
pub const SHELL_FAIL_HEAD_BYTES: usize = 8 * 1024;
/// Tail bytes kept for a command that failed or timed out.
pub const SHELL_FAIL_TAIL_BYTES: usize = 24 * 1024;
/// Maximum characters kept on one line before shortening it.
pub const MAX_LINE_CHARS: usize = 2_000;
/// Approximate byte length of a repeat note; shorter repeats are printed verbatim.
const REPEAT_NOTE_BYTES: usize = 40;

/// Formatted command output with line count and truncation flag.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FormattedOutput {
    /// Rendered output text.
    pub text: String,
    /// Total raw lines observed before collapsing/truncating.
    pub total_lines: usize,
    /// Whether any lines were cut or shortened.
    pub cut: bool,
}

#[derive(Debug)]
struct Entry {
    number: usize,
    text: String,
    repeats: usize,
    cost: usize,
}

#[derive(Debug, Clone, Copy)]
struct Cut {
    first: usize,
    last: usize,
    bytes: usize,
}

/// Formats raw terminal/command output with repeat collapsing, per-line shortening, and an
/// asymmetric head/tail byte window.
#[must_use]
pub fn format_shell_output(raw: &str, succeeded: bool) -> FormattedOutput {
    let trimmed = raw.trim_end_matches(['\n', '\r']);
    if trimmed.is_empty() {
        return FormattedOutput {
            text: String::new(),
            total_lines: 0,
            cut: false,
        };
    }
    let (head_limit, tail_limit) = if succeeded {
        (SHELL_HEAD_BYTES, SHELL_TAIL_BYTES)
    } else {
        (SHELL_FAIL_HEAD_BYTES, SHELL_FAIL_TAIL_BYTES)
    };
    let (entries, total_lines, shortened) = collapse_lines(trimmed);
    let (head, tail, cut) = window(entries, head_limit, tail_limit);
    let text = render_window(&head, cut, total_lines, &tail);
    FormattedOutput {
        text,
        total_lines,
        cut: cut.is_some() || shortened,
    }
}

/// Formats the complete structured report for a `shell` tool invocation.
#[must_use]
pub fn format_shell_report(
    exit_code: Option<i64>,
    elapsed_ms: u64,
    dir_label: &str,
    raw_output: &str,
    timeout_secs: u64,
) -> String {
    let succeeded = exit_code == Some(0);
    let formatted = format_shell_output(raw_output, succeeded);
    let mut out = String::new();
    match exit_code {
        Some(code) => {
            let tenths = elapsed_ms / 100;
            let whole = tenths / 10;
            let frac = tenths % 10;
            let _infallible = writeln!(out, "Exit code: {code}");
            let _infallible = writeln!(out, "Wall time: {whole}.{frac}s");
        }
        None => {
            let _infallible = writeln!(
                out,
                "Timed out after: {timeout_secs}s (terminated with its process group; a command \
                 that should end quickly is more likely stuck, looping, or waiting for input than \
                 slow — find why before increasing the timeout)"
            );
        }
    }
    let _infallible = writeln!(out, "Directory: {dir_label}");
    if formatted.cut {
        let _infallible = writeln!(out, "Total output lines: {}", formatted.total_lines);
    }
    out.push_str("Output:");
    if !formatted.text.is_empty() {
        out.push('\n');
        out.push_str(&formatted.text);
    }
    out
}

fn collapse_lines(text: &str) -> (Vec<Entry>, usize, bool) {
    let mut entries: Vec<Entry> = Vec::new();
    let mut total_lines = 0_usize;
    let mut shortened = false;
    for raw_line in text.split('\n') {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);
        total_lines = total_lines.saturating_add(1);
        let (shown, was_cut) = shorten_line(line);
        shortened |= was_cut;
        if let Some(last) = entries.last_mut()
            && last.text == shown
        {
            if last.repeats == 0 {
                last.cost = last.cost.saturating_add(REPEAT_NOTE_BYTES);
            }
            last.repeats = last.repeats.saturating_add(1);
            continue;
        }
        let cost = shown.len().saturating_add(1);
        entries.push(Entry {
            number: total_lines,
            text: shown,
            repeats: 0,
            cost,
        });
    }
    (entries, total_lines, shortened)
}

fn shorten_line(line: &str) -> (String, bool) {
    let Some((byte_idx, _)) = line.char_indices().nth(MAX_LINE_CHARS) else {
        return (line.to_owned(), false);
    };
    let head = line.get(..byte_idx).unwrap_or_default();
    let rest_chars = line.get(byte_idx..).map_or(0, |rest| rest.chars().count());
    (
        format!("{head} ... ({rest_chars} more characters on this line)"),
        true,
    )
}

fn window(
    entries: Vec<Entry>,
    head_limit: usize,
    tail_limit: usize,
) -> (Vec<Entry>, VecDeque<Entry>, Option<Cut>) {
    let mut head = Vec::new();
    let mut head_bytes = 0_usize;
    let mut closed = false;
    let mut tail = VecDeque::new();
    let mut tail_bytes = 0_usize;
    let mut cut: Option<Cut> = None;

    for entry in entries {
        if !closed && head_bytes.saturating_add(entry.cost) <= head_limit {
            head_bytes = head_bytes.saturating_add(entry.cost);
            head.push(entry);
            continue;
        }
        closed = true;
        tail_bytes = tail_bytes.saturating_add(entry.cost);
        tail.push_back(entry);
        while tail_bytes > tail_limit {
            let Some(dropped) = tail.pop_front() else {
                break;
            };
            tail_bytes = tail_bytes.saturating_sub(dropped.cost);
            record_cut(&mut cut, &dropped);
        }
    }
    (head, tail, cut)
}

fn record_cut(slot: &mut Option<Cut>, entry: &Entry) {
    let last = entry.number.saturating_add(entry.repeats);
    let bytes = entry
        .text
        .len()
        .saturating_add(1)
        .saturating_mul(entry.repeats.saturating_add(1));
    match slot {
        Some(cut) => {
            cut.first = cut.first.min(entry.number);
            cut.last = cut.last.max(last);
            cut.bytes = cut.bytes.saturating_add(bytes);
        }
        None => {
            *slot = Some(Cut {
                first: entry.number,
                last,
                bytes,
            });
        }
    }
}

fn render_window(
    head: &[Entry],
    cut: Option<Cut>,
    total_lines: usize,
    tail: &VecDeque<Entry>,
) -> String {
    let mut out = String::new();
    for entry in head {
        push_entry(&mut out, entry);
    }
    if let Some(cut) = cut {
        let _infallible = writeln!(
            out,
            "... lines {}-{} of {total_lines} cut ({} bytes); narrow or filter the command to \
             inspect the omitted output ...",
            cut.first, cut.last, cut.bytes
        );
    }
    for entry in tail {
        push_entry(&mut out, entry);
    }
    if out.ends_with('\n') {
        let _popped = out.pop();
    }
    out
}

fn push_entry(out: &mut String, entry: &Entry) {
    let _infallible = writeln!(out, "{}", entry.text);
    if entry.repeats == 0 {
        return;
    }
    if entry
        .repeats
        .saturating_mul(entry.text.len().saturating_add(1))
        <= REPEAT_NOTE_BYTES
    {
        for _ in 0..entry.repeats {
            let _infallible = writeln!(out, "{}", entry.text);
        }
    } else {
        let _infallible = writeln!(out, "... the same line {} more times ...", entry.repeats);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collapses_repeated_lines_and_shortens_long_lines() {
        let spam = "compiling widget\n".repeat(20);
        let formatted = format_shell_output(&spam, true);
        assert_eq!(formatted.total_lines, 20);
        assert!(formatted.text.contains("the same line 19 more times"));

        let mega = "a".repeat(MAX_LINE_CHARS + 50);
        let cut = format_shell_output(&mega, true);
        assert!(cut.cut);
        assert!(cut.text.contains("50 more characters on this line"));
    }

    #[test]
    fn keeps_asymmetric_head_and_tail_with_line_numbers_and_report_header() {
        let mut big = String::new();
        for idx in 1..=2000 {
            let _infallible = writeln!(big, "line {idx:04}: {}", "x".repeat(40));
        }
        let report = format_shell_report(Some(1), 1450, ". (on remote-box)", &big, 120);
        assert!(report.contains("Exit code: 1"));
        assert!(report.contains("Wall time: 1.4s"));
        assert!(report.contains("Directory: . (on remote-box)"));
        assert!(report.contains("Total output lines: 2000"));
        assert!(report.contains("line 0001:"));
        assert!(report.contains("line 2000:"));
        assert!(report.contains("cut ("));
    }
}
