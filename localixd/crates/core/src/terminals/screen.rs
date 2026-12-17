//! A terminal's screen as clients are sent it (`_ai.localix/terminals/frame`). The engine draws
//! the screen (`vt::View`: what changed since its last drawing), and the rows it drew are kept
//! here, each with its wire id, its wrap, its selection and its text as spans of one look each;
//! a viewer is then sent the rows that changed, and one that starts viewing, or missed a frame,
//! the whole screen from what is kept. Nothing a view draws is lost (`tests/lossless.rs`): a
//! row's blank cells of the default look at its end are left out, a wide character and a cell of
//! several code points are spans of their own, a palette colour says its entry
//! (`looks.rs`). The engine knows nothing of the wire.

use std::collections::{BTreeSet, HashMap};

use localixd_contracts::ext::terminal_frame::{
    CellAt, TerminalColors, TerminalColumns, TerminalFound, TerminalFrame, TerminalLine,
    TerminalMark, TerminalScroll, TerminalSpan,
};
use localixd_contracts::ext::terminals::{Cells, TerminalEnd};
use localixd_contracts::ids::TerminalId;
use localixd_contracts::wire::{Count, True};
use localixd_vt::{Colors, Cursor, Frame, Row, RowId, Scrollbar, Span, Style, Wide};

use super::looks::{self, Styles};

/// One span as kept: its first column, its text, its look, whether it is one wide character,
/// and whether it is one cell of several code points.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Kept {
    x: u16,
    text: String,
    style: Style,
    wide: bool,
    cluster: bool,
}

/// One row as kept: the engine's id, the wire's, and what a view draws of it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct KeptRow {
    engine: RowId,
    id: u64,
    wrapped: bool,
    selected: Option<(u16, u16)>,
    spans: Vec<Kept>,
}

/// The wire ids a terminal gives its rows: each new row the next, never one given before.
#[derive(Debug, Default)]
pub(super) struct Ids(u64);

impl Ids {
    fn fresh(&mut self) -> u64 {
        self.0 = self.0.saturating_add(1);
        self.0
    }
}

/// The colours a viewer was last told: told again only when they change.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub(super) struct Told {
    colors: Option<TerminalColors>,
}

/// What a drawing changed: the rows, whether anything else a viewer is told did, and whether
/// the screen's size did (every viewer is then sent the whole screen).
#[derive(Debug, Default)]
pub(super) struct Changed {
    pub(super) rows: BTreeSet<u16>,
    pub(super) rest: bool,
    pub(super) size: bool,
}

impl Changed {
    /// Whether there is anything to tell.
    pub(super) fn any(&self) -> bool {
        self.rest || !self.rows.is_empty()
    }
}

/// What a frame says besides its rows.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct Rest {
    cursor: Cursor,
    scroll: Scrollbar,
    alternate: bool,
    mouse: bool,
    matches: Vec<Span>,
    current: Option<Span>,
    found: Option<(u64, u64)>,
}

/// The screen as last drawn, kept for the viewers it is sent to.
#[derive(Debug, Default)]
pub(super) struct Screen {
    rows: Vec<KeptRow>,
    columns: u16,
    rest: Rest,
    colors: Colors,
    /// `colors` as the wire says them, made when they change.
    wire_colors: Option<TerminalColors>,
}

impl Screen {
    /// Takes in `frame`, the engine's drawing: the rows it drew replace those kept, each keeping
    /// its wire id while it keeps its engine id; a new row gets a fresh one from `ids`.
    pub(super) fn update(&mut self, frame: &Frame, ids: &mut Ids) -> Changed {
        let mut changed = Changed::default();
        let lines = usize::from(frame.lines);
        if self.rows.len() != lines || self.columns != frame.columns {
            self.rows.resize_with(lines, KeptRow::default);
            self.columns = frame.columns;
            changed.rest = true;
            changed.size = true;
        }
        let mut moved = take_moved(&mut self.rows, &frame.rows);
        for row in &frame.rows {
            let Some(kept) = self.rows.get_mut(usize::from(row.y)) else {
                continue;
            };
            let drawn = (frame.full || row.dirty).then(|| spans(row));
            if kept.engine == row.id {
                // The common case, kept in place: what changed of it is told.
                let mut differs = (kept.wrapped, kept.selected) != (row.wrapped, row.selected);
                (kept.wrapped, kept.selected) = (row.wrapped, row.selected);
                if let Some(drawn) = drawn.filter(|drawn| *drawn != kept.spans) {
                    kept.spans = drawn;
                    differs = true;
                }
                if differs {
                    changed.rows.insert(row.y);
                }
                continue;
            }
            let mut next = moved.remove(&row.id).unwrap_or_else(|| KeptRow {
                engine: row.id,
                id: ids.fresh(),
                ..KeptRow::default()
            });
            (next.wrapped, next.selected) = (row.wrapped, row.selected);
            if let Some(drawn) = drawn {
                next.spans = drawn;
            }
            *kept = next;
            changed.rows.insert(row.y);
        }
        let rest = Rest {
            cursor: frame.cursor,
            scroll: frame.scroll,
            alternate: frame.alternate,
            mouse: frame.mouse_taken,
            matches: frame.matches.clone(),
            current: frame.current,
            found: frame.found,
        };
        if rest != self.rest || self.colors != frame.colors || self.wire_colors.is_none() {
            if self.colors != frame.colors || self.wire_colors.is_none() {
                self.colors.clone_from(&frame.colors);
                self.wire_colors = looks::colors(&self.colors);
            }
            self.rest = rest;
            changed.rest = true;
        }
        changed
    }

    /// The message for terminal `id`: the rows `only` names, every row when none; the colours
    /// on a whole screen or when `told` had others; how its program `ended`, once it has, on a
    /// whole screen (a viewer already watching hears `exited`, so the frame its end sends is the
    /// same whichever comes first). None when a number does not fit the wire.
    pub(super) fn message(
        &self,
        id: &TerminalId,
        only: Option<&BTreeSet<u16>>,
        told: &mut Told,
        ended: Option<TerminalEnd>,
    ) -> Option<TerminalFrame> {
        let mut styles = Styles::new(&self.colors);
        let lines = (0..=u16::MAX)
            .zip(&self.rows)
            .filter(|(y, _)| only.is_none_or(|only| only.contains(y)))
            .map(|(y, row)| line(y, row, &mut styles))
            .collect::<Option<Vec<_>>>()?;
        let full = only.is_none();
        let colors = if full || told.colors != self.wire_colors {
            told.colors.clone_from(&self.wire_colors);
            Some(self.wire_colors.clone()?)
        } else {
            None
        };
        let rest = &self.rest;
        let matches = (rest.matches.iter().copied().map(mark)).collect::<Option<Vec<_>>>()?;
        Some(TerminalFrame {
            terminal_id: id.clone(),
            cols: Cells::new(u64::from(self.columns)).ok()?,
            rows: Cells::new(u64::try_from(self.rows.len()).ok()?).ok()?,
            full,
            lines,
            styles: styles.table,
            cursor: looks::cursor(&rest.cursor),
            alternate: rest.alternate,
            scroll: TerminalScroll {
                total: Count::new(rest.scroll.total).ok()?,
                offset: Count::new(rest.scroll.offset).ok()?,
                len: Count::new(rest.scroll.len).ok()?,
            },
            colors,
            mouse_taken: rest.mouse.then_some(True),
            matches: (!matches.is_empty()).then_some(matches),
            found: rest.found.and_then(|(at, total)| {
                Some(TerminalFound {
                    at: Count::new(at).ok()?,
                    total: Count::new(total).ok()?,
                })
            }),
            current: rest.current.and_then(mark),
            ended: ended.filter(|_| full),
        })
    }
}

/// Extracts rows from `rows` whose engine id appears at another `y` in `incoming` in O(rows),
/// moving out of overwritten slots with zero clones; returns an empty map when no row moved.
fn take_moved(rows: &mut [KeptRow], incoming: &[Row]) -> HashMap<RowId, KeptRow> {
    let any_moved = incoming.iter().any(|row| {
        rows.get(usize::from(row.y))
            .is_none_or(|k| k.engine != row.id)
    });
    if !any_moved {
        return HashMap::new();
    }
    let mut by_engine: HashMap<RowId, usize> = HashMap::with_capacity(rows.len());
    for (idx, kept) in rows.iter().enumerate() {
        if kept.id != 0 {
            by_engine.insert(kept.engine, idx);
        }
    }
    let mut overwritten = vec![false; rows.len()];
    for row in incoming {
        let y = usize::from(row.y);
        if rows.get(y).is_some_and(|k| k.engine != row.id) {
            overwritten[y] = true;
        }
    }
    let mut taken: HashMap<RowId, KeptRow> = HashMap::with_capacity(incoming.len());
    for row in incoming {
        let y = usize::from(row.y);
        if rows.get(y).is_some_and(|k| k.engine == row.id) || taken.contains_key(&row.id) {
            continue;
        }
        if let Some(&old_idx) = by_engine.get(&row.id) {
            let kept = if overwritten[old_idx] {
                std::mem::take(&mut rows[old_idx])
            } else {
                rows[old_idx].clone()
            };
            taken.insert(row.id, kept);
        }
    }
    taken
}

/// A drawn row as spans: a wide character, and a cell of several code points, a span of its own;
/// the second column of a wide character left out; the empty column a wide character that went
/// on to the next row left, a blank; the blank cells of the default look at the end left out.
fn spans(row: &Row) -> Vec<Kept> {
    let shown = (row.cells.iter())
        .rposition(|cell| {
            let blank = matches!(row.text_of(cell), "" | " ") || cell.wide == Wide::Head;
            !(blank && cell.style == Style::default())
        })
        .map_or(0, |last| last.saturating_add(1));
    let mut spans: Vec<Kept> = if shown == 0 {
        Vec::new()
    } else {
        Vec::with_capacity(8)
    };
    // Whether the last span is still open: a narrow cell of one character and the same look
    // joins it.
    let mut open = false;
    for (x, cell) in (0..=u16::MAX).zip(row.cells.iter().take(shown)) {
        if cell.wide == Wide::Tail {
            open = false;
            continue;
        }
        let wide = cell.wide == Wide::Wide;
        let text = match row.text_of(cell) {
            _ if cell.wide == Wide::Head => " ",
            "" => " ",
            text => text,
        };
        let cluster = !wide && text.len() > 1 && text.chars().nth(1).is_some();
        match spans.last_mut() {
            Some(last) if open && !wide && !cluster && last.style == cell.style => {
                last.text.push_str(text);
            }
            _ => {
                spans.push(Kept {
                    x,
                    text: text.to_owned(),
                    style: cell.style,
                    wide,
                    cluster,
                });
                open = !wide && !cluster;
            }
        }
    }
    spans
}

/// Row `y` as the wire says it.
fn line(y: u16, row: &KeptRow, styles: &mut Styles<'_>) -> Option<TerminalLine> {
    let spans = (row.spans.iter())
        .map(|span| {
            Some(TerminalSpan {
                x: CellAt::new(u64::from(span.x)).ok()?,
                text: span.text.clone(),
                style: styles.index(&span.style),
                wide: span.wide.then_some(True),
                cluster: span.cluster.then_some(True),
            })
        })
        .collect::<Option<Vec<_>>>()?;
    let selected = match row.selected {
        Some((from, to)) => Some(TerminalColumns {
            from: CellAt::new(u64::from(from)).ok()?,
            to: CellAt::new(u64::from(to)).ok()?,
        }),
        None => None,
    };
    Some(TerminalLine {
        id: Count::new(row.id).ok()?,
        y: CellAt::new(u64::from(y)).ok()?,
        wrapped: row.wrapped.then_some(True),
        selected,
        spans,
    })
}

/// A find's match, or a stretch of a link, as the wire says it.
pub(super) fn mark(span: Span) -> Option<TerminalMark> {
    Some(TerminalMark {
        y: CellAt::new(u64::from(span.y)).ok()?,
        from: CellAt::new(u64::from(span.from)).ok()?,
        to: CellAt::new(u64::from(span.to)).ok()?,
    })
}
