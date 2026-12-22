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

/// How a command run for a tool came out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    /// It ended with this exit code.
    Exited(i64),
    /// It ended with none: a signal killed it, this one when the computer says which.
    Signalled(Option<i64>),
    /// It had not ended when the time ran out.
    TimedOut,
}

impl Outcome {
    /// Its exit code, when it ended with one.
    #[must_use]
    pub const fn code(self) -> Option<i64> {
        match self {
            Self::Exited(code) => Some(code),
            Self::Signalled(_) | Self::TimedOut => None,
        }
    }

    /// Whether it ended with exit code 0.
    #[must_use]
    pub const fn succeeded(self) -> bool {
        matches!(self, Self::Exited(0))
    }
}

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
    let mut win = Window::new(head_limit, tail_limit);
    let mut pending: Option<Entry> = None;
    let mut total_lines = 0_usize;
    let mut shortened = false;
    for raw_line in trimmed.split('\n') {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);
        total_lines = total_lines.saturating_add(1);
        let (shown, was_cut) = shorten_line(line);
        shortened |= was_cut;
        if let Some(last) = &mut pending
            && last.text == shown
        {
            if last.repeats == 0 {
                last.cost = last.cost.saturating_add(REPEAT_NOTE_BYTES);
            }
            last.repeats = last.repeats.saturating_add(1);
            continue;
        }
        if let Some(done) = pending.take() {
            win.push(done);
        }
        let cost = shown.len().saturating_add(1);
        pending = Some(Entry {
            number: total_lines,
            text: shown,
            repeats: 0,
            cost,
        });
    }
    if let Some(done) = pending {
        win.push(done);
    }
    let text = render_window(&win.head, win.cut, total_lines, &win.tail);
    FormattedOutput {
        text,
        total_lines,
        cut: win.cut.is_some() || shortened,
    }
}

/// Formats the complete structured report for a `bash` tool invocation, `output` its output as
/// [`format_shell_output`] made it.
#[must_use]
pub fn format_shell_report(
    outcome: Outcome,
    elapsed_ms: u64,
    dir_label: &str,
    output: &FormattedOutput,
    timeout_secs: u64,
) -> String {
    let mut out = String::new();
    let tenths = elapsed_ms / 100;
    let wall = format!("Wall time: {}.{}s", tenths / 10, tenths % 10);
    match outcome {
        Outcome::Exited(code) => {
            let _infallible = writeln!(out, "Exit code: {code}\n{wall}");
        }
        Outcome::Signalled(Some(signal)) => {
            let _infallible = writeln!(out, "Killed by signal: {signal}\n{wall}");
        }
        Outcome::Signalled(None) => {
            let _infallible = writeln!(out, "Killed: it ended without an exit code\n{wall}");
        }
        Outcome::TimedOut => {
            let _infallible = writeln!(
                out,
                "Timed out after: {timeout_secs}s (terminated with its process group; a command \
                 that should end quickly is more likely stuck, looping, or waiting for input than \
                 slow — find why before increasing the timeout)"
            );
        }
    }
    let _infallible = writeln!(out, "Directory: {dir_label}");
    if output.cut {
        let _infallible = writeln!(out, "Total output lines: {}", output.total_lines);
    }
    out.push_str("Output:");
    if !output.text.is_empty() {
        out.push('\n');
        out.push_str(&output.text);
    }
    out
}

struct Window {
    head: Vec<Entry>,
    head_bytes: usize,
    head_limit: usize,
    closed: bool,
    tail: VecDeque<Entry>,
    tail_bytes: usize,
    tail_limit: usize,
    cut: Option<Cut>,
}

impl Window {
    const fn new(head_limit: usize, tail_limit: usize) -> Self {
        Self {
            head: Vec::new(),
            head_bytes: 0,
            head_limit,
            closed: false,
            tail: VecDeque::new(),
            tail_bytes: 0,
            tail_limit,
            cut: None,
        }
    }

    fn push(&mut self, entry: Entry) {
        if !self.closed && self.head_bytes.saturating_add(entry.cost) <= self.head_limit {
            self.head_bytes = self.head_bytes.saturating_add(entry.cost);
            self.head.push(entry);
            return;
        }
        self.closed = true;
        self.tail_bytes = self.tail_bytes.saturating_add(entry.cost);
        self.tail.push_back(entry);
        while self.tail_bytes > self.tail_limit {
            let Some(dropped) = self.tail.pop_front() else {
                break;
            };
            self.tail_bytes = self.tail_bytes.saturating_sub(dropped.cost);
            record_cut(&mut self.cut, &dropped);
        }
    }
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
        let output = format_shell_output(&big, false);
        let report =
            format_shell_report(Outcome::Exited(1), 1450, ". (on remote-box)", &output, 120);
        assert!(report.contains("Exit code: 1"));
        assert!(report.contains("Wall time: 1.4s"));
        assert!(report.contains("Directory: . (on remote-box)"));
        assert!(report.contains("Total output lines: 2000"));
        assert!(report.contains("line 0001:"));
        assert!(report.contains("line 2000:"));
        assert!(report.contains("cut ("));
    }
}
