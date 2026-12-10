//! What is read of a session: its screen as text, as the model reads it with what is known of
//! the program under it, its history as the daemon keeps it, the program in front and the folder
//! it is in; and the person's typing, which reads what waited for them.

use std::fmt::Write as _;
use std::path::PathBuf;

use super::super::daemon::client::ANSWER_MOST;
use super::super::daemon::{params, wire};
use super::{Session, wait};

/// Whether `text`, typed by the person in the window, may put something on a shell's line: a
/// key of theirs, or an arrow that brings a line back from the history; not what the window
/// answers a program for them (its attributes, the pointer, where the cursor is).
pub(super) fn edits_the_line(text: &str) -> bool {
    let arrow = ["\x1b[A", "\x1b[B", "\x1bOA", "\x1bOB"].contains(&text);
    arrow || !(text.len() > 1 && text.starts_with('\x1b'))
}

impl Session {
    /// Whether a line typed now goes to the person's shell at its prompt and to nothing else:
    /// the shell in front (the terminal's own program, not one it runs), no command at work by
    /// its marks, and nothing typed since it last said its prompt is ready. `marked`: that mark
    /// is needed; else a shell that never marks one (fish, `exec tmux`) takes the line as well.
    pub fn at_prompt(&self, marked: bool) -> bool {
        let state = self.shared.lock();
        let heard = &state.heard;
        let shell = (heard.front.as_ref()).is_some_and(|front| Some(front.pid) == heard.root);
        let prompted = state.shell.prompts() > 0;
        shell
            && !state.ended
            && state.shell.running().is_none()
            && (prompted || !marked)
            && !(prompted && state.shell.typed_since_prompt())
    }

    /// The person typed `text` in the window: a note that waited for them is read, what the
    /// program said it finished or failed is seen, and so is a command of theirs that ended
    /// unseen, and a bell rung unseen. What the window types for them (a reply to the program's
    /// question, the mouse, an arrow) starts with an escape, and reads nothing.
    pub(super) fn attended(&self, text: &str) {
        if text.len() > 1 && text.starts_with('\x1b') {
            return;
        }
        let heard = {
            let mut state = self.shared.lock();
            state.records.seen();
            let rang = state.told.rang.take().is_some();
            let seen = state.told.unseen.take().is_some() || rang;
            if state.told.note.take().is_some() || seen {
                state.told.on_note.clone()
            } else {
                None
            }
        };
        if let Some(heard) = heard {
            heard();
        }
        super::status::statused(&self.shared);
    }

    /// What the screen shows, as text: kept when the terminal closes, shown again when it is
    /// restored.
    pub fn text(&self) -> String {
        self.shared.lock().screen.text()
    }

    /// The last `lines` lines of its history and its screen, as plain text, as the daemon keeps
    /// them: what a person attaches of a terminal to a message (the program's own words,
    /// untrusted). What is on the screen alone when the daemon does not answer.
    pub fn last_lines(&self, lines: usize) -> String {
        self.read(&params::history(&self.id, lines))
            .unwrap_or_else(|why| {
                log::warn!("a terminal's history was not read from localixd: {why}");
                let text = self.text();
                let all: Vec<&str> = text.lines().collect();
                all[all.len().saturating_sub(lines)..].join("\n")
            })
    }

    /// The text `asked` reads, as the daemon answers it.
    fn read(&self, asked: &wire::types::TerminalsTextParams) -> Result<String, String> {
        let answer = self.client.ask(wire::TEXT, asked, ANSWER_MOST)?;
        let read = serde_json::from_value::<wire::types::TerminalsTextResult>(answer);
        read.map(|read| read.text).map_err(|why| why.to_string())
    }

    /// The screen as the model reads it, and how the program ended if it did.
    /// The screen's text is the daemon's: what it read of the program is ahead of the frames it
    /// sent, and an agent reads what was waited for. What is kept here when it does not answer.
    pub fn snapshot(&self) -> String {
        let read = self.read(&params::screen(&self.id));
        let state = self.shared.lock();
        let text = read.unwrap_or_else(|why| {
            log::warn!("a terminal's screen was not read from localixd: {why}");
            state.screen.text()
        });
        let (columns, rows) = state.screen.grid();
        let (column, row) = state.screen.cursor().unwrap_or_default();
        // What the program drew is its own words, never the app's or the person's.
        let mut out = format!(
            "screen {columns}×{rows}, cursor at row {} col {} (untrusted program output):\n{text}",
            row + 1,
            column + 1
        );
        match (state.ended, state.status) {
            (true, status) => {
                out.push('\n');
                out.push_str(&ended_words(status));
            }
            (false, _) if state.heard.secret => out.push_str(wait::ASKING_NOTE),
            (false, _) => {
                if let Some(since) = state.shell.running() {
                    let _ = write!(
                        out,
                        "\n(the shell's command has run for {}s)",
                        since.elapsed().as_secs()
                    );
                } else if let Some(code) = state.shell.ended().1.and_then(|ended| ended.code) {
                    let _ = write!(out, "\n(the shell's last command exited with {code})");
                }
            }
        }
        out
    }

    /// The command line of the program in front now (from a script's own name where a runtime
    /// runs it), if it is known: its arguments are the program's, untrusted as its output is.
    pub fn front_command(&self) -> Option<Vec<String>> {
        let state = self.shared.lock();
        let front = state.heard.front.as_ref()?;
        (!front.argv.is_empty()).then(|| super::super::front::from_script(front.argv.clone()))
    }

    /// The folder the program in front is in now (the shell's after a `cd`), else the one its
    /// shell last said, if either is known.
    pub fn folder(&self) -> Option<PathBuf> {
        let state = self.shared.lock();
        let front = (state.heard.front.as_ref()).and_then(|front| front.cwd.clone());
        front.or_else(|| state.heard.folder.clone())
    }
}

/// How a program ended, as its terminal says it: with its exit code when it is known.
pub(in crate::terminal) fn ended_words(status: Option<i32>) -> String {
    match status {
        Some(code) => format!("(the program exited with {code})"),
        None => "(the program ended)".into(),
    }
}
