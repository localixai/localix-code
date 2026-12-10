//! The port of a terminal's screen: what the daemon and its tests ask of an engine, in this
//! crate's own types alone (`frame`). An engine is an adapter behind it (libghostty-vt's is
//! `ghostty.rs`, AGENTS.md P5); another is one more adapter held to the same tests
//! (`tests/port.rs`), and nothing above the port changes.

use localixd_contracts::time::Now;

use crate::frame::{
    CellPixels, Content, Count, Edge, FindStep, Frame, Geometry, Key, Link, Mouse, OptionMeta,
    Palette, Place, Said, ScrollTo, Scrollbar, Selecting, Span,
};

/// What an engine cannot do: a size with no rows or no columns, or the engine's own refusal of
/// what it was asked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("the terminal core refused {what}")]
pub struct Refused {
    pub(crate) what: &'static str,
}

/// One terminal's screen and history, the parser that reads a program's output into them, and
/// the encoders that turn what a person does into the bytes the program reads, as it asked.
/// The daemon keeps one per terminal it runs; every client attached sees the same screen.
pub trait Engine: Send + Sized {
    /// What draws the screen for one viewer: it remembers what that viewer was sent, so the next
    /// frame carries only the rows that changed.
    type View: View<Self>;

    /// A place in the history pinned to its cell: it follows the cell as rows scroll, wrap again
    /// on a resize, or go with the oldest history (then it is nowhere). What lets each viewer of
    /// one terminal keep its own first row and its own selection.
    type Anchor: Send + std::fmt::Debug;

    /// A screen of `rows` by `columns`, empty, with its history.
    ///
    /// # Errors
    /// The engine could not be made (out of memory, a size it refuses).
    fn new(rows: u16, columns: u16) -> Result<Self, Refused>;

    /// A viewer's drawer, which sends its first frame whole.
    ///
    /// # Errors
    /// The engine could not make one.
    fn view(&self) -> Result<Self::View, Refused>;

    /// Takes in a program's output, read at `now`. A frame the program holds back (synchronized
    /// output) is kept until it lets go, or until [`Engine::hold_due`].
    fn feed(&mut self, bytes: &[u8], now: Now);

    /// When a frame the program holds is let go of, as though it had: the one moment the caller
    /// arms a timer for (P1); none while it holds nothing.
    fn hold_due(&self) -> Option<Now>;

    /// Lets go of a frame held past its most at `now`; whether there was one.
    fn let_go_if_due(&mut self, now: Now) -> bool;

    /// Whether the program holds a frame back now.
    fn synchronized(&self) -> bool;

    /// What the engine answered the program's queries since it was last asked (a cursor
    /// position, a device's attributes): bytes to write to the program, in order.
    fn replies(&mut self) -> Vec<u8>;

    /// What the program told its terminal beyond the screen since this was last asked, in the
    /// order it said it (a title, its folder, the bell, a copy, a note, its status, its shell's
    /// steps, a reset): at most [`SAID_MOST`](crate::SAID_MOST), each string bounded.
    fn said(&mut self) -> Vec<Said>;

    /// The screen's size: rows, then columns.
    fn size(&self) -> (u16, u16);

    /// A cell's size in pixels, as the last resize gave it.
    fn cell_pixels(&self) -> CellPixels;

    /// Where the cursor is on the screen: row and column, from 1.
    fn cursor(&self) -> (u16, u16);

    /// The program shows the cursor.
    fn cursor_visible(&self) -> bool;

    /// The program asked cursor keys to be sent in their application form.
    fn application_cursor(&self) -> bool;

    /// The screen becomes `rows` by `columns`, lines wrapped again; `cell` is a cell's size in a
    /// view's pixels, which a program that asks is told.
    ///
    /// # Errors
    /// The engine refused the size.
    fn resize(&mut self, rows: u16, columns: u16, cell: CellPixels) -> Result<(), Refused>;

    /// Its history is held to `lines` rows and `bytes`, whichever comes first (a new screen
    /// keeps the engine's own).
    ///
    /// # Errors
    /// No rows or no bytes, or a limit the engine refuses; the limits stay as they were.
    fn keep_history(&mut self, lines: usize, bytes: usize) -> Result<(), Refused>;

    /// Its history goes and the screen stays (a view scrolled into it is brought to the screen).
    fn clear_history(&mut self);

    /// The colours the terminal is given, under what a program sets.
    fn set_colors(&mut self, palette: &Palette);

    /// The bytes `key` sends, as the program asked keys to be sent (its keyboard modes, cursor
    /// keys); empty for a key that sends nothing.
    fn encode_key(&mut self, key: &Key, meta: OptionMeta) -> Vec<u8>;

    /// The bytes a pointer event sends to a program that takes the mouse; `held` says a button
    /// is down. Empty when the program takes no mouse.
    fn encode_mouse(&mut self, mouse: &Mouse, geometry: &Geometry, held: bool) -> Vec<u8>;

    /// The bytes a paste of `text` sends: bracketed when the program asked for it, and with no
    /// control that could end the paste early.
    fn paste_bytes(&self, text: &str) -> Vec<u8>;

    /// The bytes that tell the program the terminal gained or lost focus, when it asked.
    fn focus_report(&self, on: bool) -> Vec<u8>;

    /// The program draws on the other screen (a full-screen one).
    fn alternate(&self) -> bool;

    /// The program takes the mouse.
    fn mouse_tracking(&self) -> bool;

    /// The program asked for pastes bracketed.
    fn bracketed_paste(&self) -> bool;

    /// The wheel on the other screen sends arrow keys.
    fn alternate_scroll(&self) -> bool;

    /// Scrolls the view by `rows`, up for negative.
    fn scroll(&mut self, rows: isize);

    /// Scrolls the view to `to`.
    fn scroll_to(&mut self, to: ScrollTo);

    /// Starts, grows or ends a selection by a pointer event; the edge it is dragged past, which
    /// the view scrolls on toward.
    fn select(&mut self, mouse: &Mouse, geometry: &Geometry) -> Option<Edge>;

    /// Selects everything, history and screen.
    fn select_all(&mut self);

    /// The selected text as it is copied; none when nothing is selected.
    fn selection_text(&self) -> Option<String>;

    /// A step of a find, and where it is.
    fn find(&mut self, step: &FindStep) -> Count;

    /// The matches of the find in the `lines` rows from `top`, and the one it is at.
    fn found_in_view(&mut self, top: u64, lines: u16) -> (Vec<Span>, Option<Span>);

    /// The link the cell at `column` of row `y` in view is part of.
    fn link_at(&self, column: u16, y: u16) -> Option<Link>;

    /// The whole screen as text, a line per row, trailing blanks left out.
    fn text(&self) -> String;

    /// The screen as text to look in: a line that wrapped is one line.
    fn search_text(&self) -> String;

    /// The last `lines` lines of history and screen as text.
    fn last_lines(&self, lines: usize) -> String;

    /// The cursor stands at a shell's prompt.
    fn at_prompt(&self) -> bool;

    /// What the cell at `row` and `column` holds, as the shell's marks divide the screen.
    fn content(&self, row: u16, column: u16) -> Option<Content>;

    /// The bytes the screen and its history take.
    fn memory(&self) -> u64;

    /// How much there is to scroll now, and where the view is.
    fn scrollbar(&self) -> Scrollbar;

    /// A place pinned at `at`; none outside the history and screen.
    fn anchor(&self, at: Place) -> Option<Self::Anchor>;

    /// Where `anchor` is now; none once its row is gone.
    fn place(&self, anchor: &Self::Anchor) -> Option<Place>;

    /// The selection becomes the cells between two places, both in, run as `selecting` says;
    /// none clears it.
    fn select_between(&mut self, between: Option<(Place, Place)>, selecting: Selecting);

    /// The word the cell at `at` is part of: its first cell and its last.
    fn word(&self, at: Place) -> Option<(Place, Place)>;

    /// The line the cell at `at` is part of, the rows it wrapped over included.
    fn line(&self, at: Place) -> Option<(Place, Place)>;

    /// The first cell of the history and the last of the screen.
    fn everything(&self) -> Option<(Place, Place)>;

    /// Every match of `needle` in the history and screen, top to bottom, case folded unless
    /// `case`; nothing is kept, so each viewer may look for its own.
    fn matches(&self, needle: &str, case: bool) -> Vec<(Place, Place)>;
}

/// Draws an engine's screen for one viewer.
pub trait View<E> {
    /// Fills `into` with what the viewer is to draw: every row when `full` or on the first
    /// frame, else the rows that changed since its last; whether there is anything to draw.
    fn frame(&mut self, engine: &E, into: &mut Frame, full: bool) -> bool;

    /// How much there is to scroll, as of the last frame.
    fn scroll(&self) -> Scrollbar;
}
