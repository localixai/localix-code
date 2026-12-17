//! What one connection viewing a terminal sees of it, its own and no other's: the first row it is
//! shown (pinned to its cell as output goes on, or following the screen), its selection (pinned
//! to its two ends' cells) and its find (what it looks for, the matches, the current one). The
//! engine has one viewport and one selection; a viewer's [`Look`] is put on it just before it is
//! drawn, copied or asked a link for (`frames.rs`), so viewers never move each other's view.

use localixd_contracts::ext::terminal_view::{TerminalFind, TerminalSelect};
use localixd_vt::{Engine, Ghostty, Place, ScrollTo, Selecting, Span};

use super::screen::{Screen, Told};

/// A place the engine follows.
type Anchor = <Ghostty as Engine>::Anchor;

/// What the engine is set to for a viewer's drawing: the first row shown (none: the screen,
/// following the output), the cells selected and how the selection runs.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
pub(super) struct Look {
    pub(super) top: Option<u64>,
    pub(super) selected: Option<(Place, Place)>,
    pub(super) selecting: Selecting,
}

impl Look {
    /// Sets the engine to this look.
    pub(super) fn show(&self, engine: &mut Ghostty) {
        engine.scroll_to(self.top.map_or(ScrollTo::Bottom, ScrollTo::Row));
        engine.select_between(self.selected, self.selecting);
    }
}

/// A selection: its two ends, how it runs between them (as text, or a block), and the screen
/// it was made on (the other screen has its own cells; a selection made on one is not shown on
/// the other).
#[derive(Debug)]
struct Selection {
    start: Anchor,
    end: Anchor,
    selecting: Selecting,
    alternate: bool,
}

/// A viewer's find: what it looks for, the matches top to bottom, the current one, and whether
/// output came since they were found.
#[derive(Debug, Default)]
struct Find {
    text: String,
    case: bool,
    hits: Vec<(Place, Place)>,
    at: Option<usize>,
    stale: bool,
}

/// A connection viewing a terminal.
#[derive(Debug, Default)]
pub(super) struct Viewer {
    /// It is to be sent the whole screen next (it just started viewing, or missed a frame).
    pub(super) full: bool,
    /// What it was last told besides its rows.
    pub(super) told: Told,
    /// What it was last sent, which the next frame is told against.
    pub(super) screen: Screen,
    /// The look its screen was last drawn with; a drawing with another is whole.
    pub(super) drawn: Option<Look>,
    /// Its look or its find changed: it is drawn whole next.
    pub(super) redraw: bool,
    top: Option<Anchor>,
    selection: Option<Selection>,
    find: Option<Find>,
}

impl Viewer {
    /// Its look now. A first row gone with the oldest history, or at the screen, follows the
    /// screen again; a selection whose ends are gone, or made on the other screen, is not shown.
    pub(super) fn look(&mut self, engine: &Ghostty) -> Look {
        let bar = engine.scrollbar();
        let bottom = bar.total.saturating_sub(bar.len);
        let top = (self.top.as_ref()).and_then(|top| engine.place(top));
        let top = top.map(|at| at.row).filter(|row| *row < bottom);
        if top.is_none() {
            self.top = None;
        }
        let shown =
            (self.selection.as_ref()).filter(|selection| selection.alternate == engine.alternate());
        let selecting = shown.map_or(Selecting::Text, |selection| selection.selecting);
        let selected = shown
            .and_then(|selection| {
                Some((
                    engine.place(&selection.start)?,
                    engine.place(&selection.end)?,
                ))
            })
            .map(|(start, end)| {
                if end < start {
                    (end, start)
                } else {
                    (start, end)
                }
            });
        Look {
            top,
            selected,
            selecting,
        }
    }

    /// The first row it is shown now: its pinned one, else the screen's first.
    fn first_row(&mut self, engine: &Ghostty) -> u64 {
        let bar = engine.scrollbar();
        (self.look(engine).top).unwrap_or_else(|| bar.total.saturating_sub(bar.len))
    }

    /// The cell `(x, y)` of the rows it is shown, as a place; none outside them.
    pub(super) fn cell(&mut self, engine: &Ghostty, x: u64, y: u64) -> Option<Place> {
        let (rows, columns) = engine.size();
        let column = u16::try_from(x).ok().filter(|x| *x < columns)?;
        let y = u16::try_from(y).ok().filter(|y| *y < rows)?;
        let row = self.first_row(engine).saturating_add(u64::from(y));
        Some(Place { row, column })
    }

    /// Its view moves `by` rows, negative toward older history, stopping at either end; at the
    /// screen it follows the output again.
    pub(super) fn scroll_by(&mut self, engine: &Ghostty, by: i64) {
        let row = i64::try_from(self.first_row(engine)).unwrap_or(i64::MAX);
        let row = u64::try_from(row.saturating_add(by)).unwrap_or(0);
        self.scroll_to(engine, Some(row));
    }

    /// It is shown `row` first (none: the screen, following the output), held within the
    /// history. Marks the viewer to redraw only when the shown first row actually changes.
    pub(super) fn scroll_to(&mut self, engine: &Ghostty, row: Option<u64>) {
        let bar = engine.scrollbar();
        let bottom = bar.total.saturating_sub(bar.len);
        let before = (self.top.as_ref())
            .and_then(|top| engine.place(top))
            .map(|at| at.row)
            .filter(|top| *top < bottom);
        let after = row.filter(|row| *row < bottom);
        self.top = after.and_then(|row| engine.anchor(Place { row, column: 0 }));
        if before != after {
            self.redraw = true;
        }
    }

    /// What `select` does to its selection; `false` when a cell it names is outside the rows it
    /// is shown.
    pub(super) fn select(&mut self, engine: &Ghostty, select: &TerminalSelect) -> bool {
        let at = |viewer: &mut Self, x: &_, y: &_| viewer.cell(engine, cell_of(*x), cell_of(*y));
        let mut selecting = Selecting::Text;
        let between = match select {
            TerminalSelect::Start { x, y } | TerminalSelect::Block { x, y } => {
                let Some(at) = at(self, x, y) else {
                    return false;
                };
                if matches!(select, TerminalSelect::Block { .. }) {
                    selecting = Selecting::Block;
                }
                Some((at, at))
            }
            TerminalSelect::Extend { x, y } => {
                let Some(to) = at(self, x, y) else {
                    return false;
                };
                let kept = self.selection.as_ref();
                selecting = kept.map_or(Selecting::Text, |kept| kept.selecting);
                let from = kept.and_then(|s| engine.place(&s.start));
                Some((from.unwrap_or(to), to))
            }
            TerminalSelect::Word { x, y } => {
                let Some(at) = at(self, x, y) else {
                    return false;
                };
                engine.word(at)
            }
            TerminalSelect::Line { x, y } => {
                let Some(at) = at(self, x, y) else {
                    return false;
                };
                engine.line(at)
            }
            TerminalSelect::All => engine.everything(),
            TerminalSelect::Clear => None,
        };
        self.selection = between.and_then(|(from, to)| {
            Some(Selection {
                start: engine.anchor(from)?,
                end: engine.anchor(to)?,
                selecting,
                alternate: engine.alternate(),
            })
        });
        self.redraw = true;
        true
    }

    /// A step of its find; where it is: the current match from 1 (0 for none), and how many.
    pub(super) fn find(&mut self, engine: &Ghostty, step: &TerminalFind) -> (usize, usize) {
        match step {
            TerminalFind::Query { text, case } => {
                let mut find = Find {
                    text: text.as_str().to_owned(),
                    case: case.unwrap_or(false),
                    ..Find::default()
                };
                find.hits = engine.matches(&find.text, find.case);
                find.at = find.hits.len().checked_sub(1);
                self.find = Some(find);
            }
            TerminalFind::Next | TerminalFind::Previous => {
                let up = *step == TerminalFind::Next;
                if let Some(find) = self.find.as_mut() {
                    refind(find, engine);
                    let total = find.hits.len();
                    find.at = find.at.filter(|_| total > 0).map(|at| {
                        if up {
                            at.checked_sub(1).unwrap_or(total.saturating_sub(1))
                        } else {
                            at.saturating_add(1) % total
                        }
                    });
                }
            }
            TerminalFind::Close => self.find = None,
        }
        self.redraw = true;
        self.reveal(engine);
        self.find.as_ref().map_or((0, 0), |find| {
            (
                find.at.map_or(0, |at| at.saturating_add(1)),
                find.hits.len(),
            )
        })
    }

    /// Its find's current match scrolled into its view, near the middle, when it is out of it.
    fn reveal(&mut self, engine: &Ghostty) {
        let Some(row) = (self.find.as_ref())
            .and_then(|find| find.hits.get(find.at?))
            .map(|(from, _)| from.row)
        else {
            return;
        };
        let len = engine.scrollbar().len;
        let top = self.first_row(engine);
        if row < top || row >= top.saturating_add(len) {
            self.scroll_to(engine, Some(row.saturating_sub(len / 2)));
        }
    }

    /// Output came: its find is looked for again before it is next drawn or stepped.
    pub(super) fn output_came(&mut self) {
        if let Some(find) = self.find.as_mut() {
            find.stale = true;
        }
    }

    /// Where its find is: the current match from 1 (0 for none), and how many; none without
    /// one. Its matches as they were last looked for (`marks` looks again first).
    pub(super) fn found(&self) -> Option<(u64, u64)> {
        let count = |n: usize| u64::try_from(n).unwrap_or(u64::MAX);
        (self.find.as_ref()).map(|find| {
            let at = find.at.map_or(0, |at| at.saturating_add(1));
            (count(at), count(find.hits.len()))
        })
    }

    /// Its find's matches among the `lines` rows from `top`, `columns` wide, and the current one.
    pub(super) fn marks(&mut self, engine: &Ghostty, top: u64) -> (Vec<Span>, Option<Span>) {
        let Some(find) = self.find.as_mut() else {
            return (Vec::new(), None);
        };
        refind(find, engine);
        let (lines, columns) = engine.size();
        let bottom = top.saturating_add(u64::from(lines));
        let mut spans = Vec::new();
        let mut current = None;
        for (index, (from, to)) in find.hits.iter().enumerate() {
            for row in from.row.max(top)..=to.row.min(bottom.saturating_sub(1)) {
                let span = Span {
                    y: u16::try_from(row.saturating_sub(top)).unwrap_or(u16::MAX),
                    from: if row == from.row { from.column } else { 0 },
                    to: if row == to.row {
                        to.column
                    } else {
                        columns.saturating_sub(1)
                    },
                };
                spans.push(span);
                if find.at == Some(index) && current.is_none() {
                    current = Some(span);
                }
            }
        }
        (spans, current)
    }
}

/// A find's matches looked for again when output came since: the current one stays the one it
/// was, by its cells, or the one now in its place.
fn refind(find: &mut Find, engine: &Ghostty) {
    if !find.stale {
        return;
    }
    let current = find.at.and_then(|at| find.hits.get(at).copied());
    find.hits = engine.matches(&find.text, find.case);
    let hits = &find.hits;
    find.at = current.and_then(|hit| {
        let at = (hits.iter().position(|other| *other == hit))
            .unwrap_or_else(|| hits.partition_point(|other| *other < hit));
        Some(at.min(hits.len().checked_sub(1)?))
    });
    find.stale = false;
}

/// A cell number of the wire, as the engine counts.
fn cell_of(at: localixd_contracts::ext::terminal_frame::CellAt) -> u64 {
    at.get()
}
