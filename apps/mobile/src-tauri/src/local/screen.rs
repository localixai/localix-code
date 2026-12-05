//! What a sign-in's program has written, as a person reads it: whole lines, terminal codes taken
//! out, and the line it is still writing (a prompt waiting for a code ends with no newline) shown
//! last. Bounded to the last lines, since a person reads only the end.

use serde::Serialize;

use super::guest::plain;

/// The most lines kept.
const KEPT: usize = 60;

/// A program's output so far.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Screen {
    /// Its whole lines, the oldest first, and the one being written last when it has text.
    pub lines: Vec<String>,
    #[serde(skip)]
    pending: String,
    #[serde(skip)]
    whole: Vec<String>,
}

impl Screen {
    /// Adds a piece of output.
    pub fn push(&mut self, piece: &str) {
        self.pending.push_str(piece);
        while let Some(at) = self.pending.find('\n') {
            let line: String = self.pending.drain(..=at).collect();
            let line = plain(line.trim_end_matches(['\n', '\r']));
            self.whole.push(line);
        }
        if self.whole.len() > KEPT {
            let extra = self.whole.len() - KEPT;
            self.whole.drain(..extra);
        }
        self.lines.clone_from(&self.whole);
        let partial = plain(&self.pending);
        if !partial.trim().is_empty() {
            self.lines.push(partial);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn whole_lines_come_first_and_the_prompt_last() {
        let mut screen = Screen::default();
        screen.push("Open this link:\nhttps://x/y\nPaste code here");
        assert_eq!(
            screen.lines,
            ["Open this link:", "https://x/y", "Paste code here"]
        );
        screen.push(" > ");
        assert_eq!(
            screen.lines.last().map(String::as_str),
            Some("Paste code here > ")
        );
        screen.push("\n\u{1b}[32mDone\u{1b}[0m\r\n");
        assert_eq!(
            screen.lines,
            [
                "Open this link:",
                "https://x/y",
                "Paste code here > ",
                "Done"
            ]
        );
    }

    #[test]
    fn only_the_last_lines_are_kept() {
        let mut screen = Screen::default();
        for n in 0..100 {
            screen.push(&format!("line {n}\n"));
        }
        assert_eq!(screen.lines.len(), KEPT);
        assert_eq!(screen.lines.first().map(String::as_str), Some("line 40"));
    }
}
