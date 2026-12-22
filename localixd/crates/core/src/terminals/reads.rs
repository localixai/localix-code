//! What a client reads of an open terminal without viewing it, once the terminal is reached (S1):
//! `text` (the screen, or the last rows of its history and screen together, cut to
//! [`TEXT_MOST`] bytes), `snapshot` (the whole screen as one full frame) and `wait` (`waits.rs`).
//! Both reads set the engine to the screen at the bottom with nothing selected; a viewer's own
//! look is put back on it before it is next drawn (`frames.rs`), so a read moves no view, and the
//! snapshot's whole drawing makes the next drawing of every look whole as well.

use localixd_contracts::acp::Error;
use localixd_contracts::ext::terminal_frame::TerminalFrame;
use localixd_contracts::ext::terminal_read::{
    TEXT_MOST, TerminalTextFrom, TerminalsSnapshotResult, TerminalsTextParams, TerminalsTextResult,
};
use localixd_contracts::wire::{True, Whole};
use localixd_vt::{Engine, View};
use serde_json::json;

use super::screen::{Ids, Screen, Told};
use super::terminal::Terminal;
use super::view::Look;
use super::{Call, Terminals};
use crate::World;
use crate::machine::Caller;

/// How many of the last rows `text` reads of the history when the call does not say.
const HISTORY_ROWS: u64 = 1000;

impl Terminals {
    /// `text`, `snapshot` or `wait` on the open terminal at `at`.
    pub(super) fn on_read(&mut self, world: &mut World, from: Caller, at: usize, call: Call) {
        let Some(terminal) = self.open.get_mut(at) else {
            return;
        };
        match call {
            Call::Text(p) => {
                let result = terminal.text(&p);
                world.answer_with(from.conn, from.req, &result);
            }
            Call::Snapshot(_) => {
                let Some(frame) = terminal.snapshot() else {
                    let error = Error::internal_error().data(json!({
                        "reason": "the terminal's screen could not be drawn",
                    }));
                    return world.answer(from.conn, from.req, Err(error));
                };
                let result = TerminalsSnapshotResult { frame, meta: None };
                world.answer_with(from.conn, from.req, &result);
            }
            Call::Wait(p) => self.wait(world, from, at, *p),
            Call::Open(_)
            | Call::List(_)
            | Call::Follow(_)
            | Call::Unfollow(_)
            | Call::Attach(_)
            | Call::Detach(_)
            | Call::Input(_)
            | Call::Resize(_)
            | Call::Scroll(_)
            | Call::ScrollTo(_)
            | Call::Select(_)
            | Call::Copy(_)
            | Call::Find(_)
            | Call::LinkAt(_)
            | Call::Close(_)
            | Call::Clear(_)
            | Call::OfProcess(_) => {}
        }
    }
}

impl Terminal {
    /// Its text as `text` reads it.
    fn text(&mut self, params: &TerminalsTextParams) -> TerminalsTextResult {
        self.show(Look::default());
        let text = match params.from.unwrap_or(TerminalTextFrom::Screen) {
            TerminalTextFrom::Screen => Engine::text(&self.screen),
            TerminalTextFrom::History => {
                let rows = params.lines.map_or(HISTORY_ROWS, Whole::get);
                Engine::last_lines(&self.screen, usize::try_from(rows).unwrap_or(usize::MAX))
            }
        };
        let (text, cut) = newest(text, TEXT_MOST);
        TerminalsTextResult {
            text,
            cut: cut.then_some(True),
            meta: None,
        }
    }

    /// Its whole screen at the bottom, nothing selected and no find's marks, as one full frame;
    /// none when the engine cannot draw it or a number does not fit the wire.
    pub(super) fn snapshot(&mut self) -> Option<TerminalFrame> {
        self.show(Look::default());
        // The drawer drew this look whole now: every viewer's next drawing is whole too.
        self.rendered = None;
        if !self.view.frame(&self.screen, &mut self.frame, true) {
            return None;
        }
        self.frame.matches.clear();
        (self.frame.current, self.frame.found) = (None, None);
        let mut screen = Screen::default();
        screen.update(&self.frame, &mut Ids::default());
        screen.message(&self.id, None, &mut Told::default(), self.end())
    }

    /// The text on its screen now that a wait looks in, a row that wraps joined to the next.
    pub(super) fn searched(&mut self) -> String {
        self.show(Look::default());
        Engine::search_text(&self.screen)
    }

    /// Whether `needle` shows on its screen now.
    pub(super) fn shows(&mut self, needle: &str) -> bool {
        self.searched().contains(needle)
    }
}

/// `text` held to its last `most` bytes, from the first whole line in them (a single line longer
/// than that from its first character in them); whether anything was cut.
fn newest(text: String, most: usize) -> (String, bool) {
    let Some(from) = text.len().checked_sub(most).filter(|from| *from > 0) else {
        return (text, false);
    };
    let start = (text.as_bytes().get(from..))
        .and_then(|rest| rest.iter().position(|byte| *byte == b'\n'))
        .map_or_else(
            || text.ceil_char_boundary(from),
            |at| from.saturating_add(at).saturating_add(1),
        );
    (text.get(start..).unwrap_or_default().to_owned(), true)
}

#[cfg(test)]
mod tests {
    use super::newest;

    #[test]
    fn the_newest_whole_lines_are_kept() {
        let cut = |text: &str, most| newest(text.to_owned(), most);
        assert_eq!(cut("ab\ncd\nef", 8), ("ab\ncd\nef".to_owned(), false));
        assert_eq!(cut("ab\ncd\nef", 5), ("ef".to_owned(), true));
        assert_eq!(cut("ab\ncd\nef", 6), ("cd\nef".to_owned(), true));
        assert_eq!(
            cut("абвгд", 5),
            ("гд".to_owned(), true),
            "at a character's start"
        );
        assert_eq!(cut("abc\n", 1), (String::new(), true));
    }
}
