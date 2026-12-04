//! What lies over a terminal's rows, laid out to draw: the cursor (a block with its character
//! in the ground's colour, a bar, an underline, or an outline where the pane is not in use), and
//! whether it blinks now; the note, which is the line that says a program ended, under what it
//! left, or else what the view offers beside the shell's prompt (an agent's session to go on
//! with: dim words, lit when pointed at, taken by a click); and the scrollbar's slider.

use super::layout::{RowPaint, Run};
use super::theme::{Paint, Theme};
use crate::surface::{Flags, Frame, Link, Shape, Span, Wide};

/// A blinking cursor's period, in seconds, shown for its first half and hidden for the second
/// (a step, never a fade).
pub(crate) const BLINK: f64 = 1.0;

/// Whether the cursor blinks now: the program asked for it (DECSCUSR, mode 12), the view is in
/// sight with the keys in the key window (`in_use`), and the person did not ask for less motion.
pub(crate) const fn blinks(frame: &Frame, in_use: bool, less_motion: bool) -> bool {
    frame.cursor.blinking
        && frame.cursor.at.is_some()
        && frame.ended.is_none()
        && in_use
        && !less_motion
}

/// The cursor as drawn over the rows: its cell (two for a wide character), its look (an outline
/// where the pane is not in use), its colour, and the character under a block in the ground's
/// colour.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CursorPaint {
    pub(crate) column: u16,
    pub(crate) y: u16,
    pub(crate) width: u16,
    pub(crate) shape: Shape,
    pub(crate) paint: Paint,
    pub(crate) under: Option<Run>,
}

/// The cursor drawn over the rows; none while it is hidden, and once the program ended (the line
/// that says so takes its place).
pub(crate) fn cursor(frame: &Frame, theme: Theme) -> Option<CursorPaint> {
    if frame.ended.is_some() {
        return None;
    }
    let (mut column, y) = frame.cursor.at?;
    if frame.cursor.wide_tail {
        column = column.saturating_sub(1);
    }
    let row = frame.rows.iter().find(|row| row.y == y);
    let cell = row.and_then(|row| row.cells.get(usize::from(column)));
    let width = if cell.is_some_and(|cell| cell.wide == Wide::Wide) {
        2
    } else {
        1
    };
    let shape = if theme.active {
        frame.cursor.shape
    } else {
        Shape::Hollow
    };
    let paint = Paint::solid(
        frame
            .colors
            .cursor
            .unwrap_or_else(|| theme.palette().cursor),
    );
    let under = (row.zip(cell))
        .filter(|_| shape == Shape::Block)
        .and_then(|(row, cell)| {
            let text = row.text_of(cell);
            (!text.is_empty() && text != " ").then(|| Run {
                bold: cell.style.flags.has(Flags::BOLD),
                italic: cell.style.flags.has(Flags::ITALIC),
                paint: Paint::solid(theme.bg()),
                text: text.to_string(),
                columns: vec![(0, column)],
                end: column + width,
            })
        });
    Some(CursorPaint {
        column,
        y,
        width,
        shape,
        paint,
        under,
    })
}

/// The address of the link an offer is to the view's pointer: a click on it is taken by the
/// terminal (`Surface::take_offer`), never opened.
pub(crate) const OFFER: &str = "localix-code:offer";

/// The note over the rows, in the ink of dim text, and the row it is on: the line that says the
/// program ended ("(the program exited with 0)"), on the cursor's row where the cursor is at a
/// line's start, else the one under it; else the words offered beside the prompt (`offered`),
/// lit while pointed at. None while the program runs and nothing is offered, or where it would
/// be past the last row.
pub(crate) fn note(frame: &Frame, theme: Theme) -> Option<(u16, RowPaint)> {
    let Some(words) = frame.ended.as_deref() else {
        let span = offered(frame)?;
        let lit = frame.link.contains(&span);
        let paint = Paint::share(theme.fg(), if lit { 0.85 } else { 0.5 });
        return Some((span.y, line(frame.offer.as_deref()?, span.from, paint)));
    };
    let (column, row) = frame
        .cursor
        .at
        .unwrap_or_else(|| (0, frame.lines.saturating_sub(1)));
    let y = if column == 0 {
        row
    } else {
        row.saturating_add(1)
    };
    if y >= frame.lines {
        return None;
    }
    Some((y, line(words, 0, Paint::share(theme.fg(), 0.5))))
}

/// `words` as a row draws them from column `from`, in `paint`.
fn line(words: &str, from: u16, paint: Paint) -> RowPaint {
    let columns = (from..).zip(words.char_indices());
    let columns = columns.map(|(column, (at, _))| (u32::try_from(at).unwrap_or(u32::MAX), column));
    let columns: Vec<(u32, u16)> = columns.collect();
    let end = from.saturating_add(u16::try_from(columns.len()).unwrap_or(u16::MAX));
    let run = Run {
        bold: false,
        italic: false,
        paint,
        text: words.to_string(),
        columns,
        end,
    };
    RowPaint {
        fills: vec![],
        boxes: vec![],
        runs: vec![run],
        decos: vec![],
    }
}

/// Where the frame's offer lies: on the cursor's row, its last letter a column short of the
/// right edge, when two columns are left between it and what is typed there; else the same
/// on the row under it. None once the program ended, while a program draws on the other
/// screen, with the cursor out of view, and where the words do not fit.
pub(crate) fn offered(frame: &Frame) -> Option<Span> {
    let words = frame.offer.as_deref()?;
    if frame.ended.is_some() || frame.alternate {
        return None;
    }
    let (column, row) = frame.cursor.at?;
    let width = u16::try_from(words.chars().count())
        .ok()
        .filter(|width| *width > 0)?;
    let from = frame.columns.checked_sub(width.saturating_add(1))?;
    let y = match from >= column.saturating_add(2) {
        true => row,
        false => row.saturating_add(1),
    };
    let to = from.saturating_add(width - 1);
    (y < frame.lines).then_some(Span { y, from, to })
}

/// The offer as a link under the cell at `column` of row `y`, when it lies there: the view's
/// pointer is a hand over it, and its click is the terminal's.
pub(crate) fn offer_at(frame: &Frame, column: u16, y: u16) -> Option<Link> {
    let span = offered(frame).filter(|span| span.y == y)?;
    (span.from..=span.to).contains(&column).then(|| Link {
        uri: OFFER.into(),
        spans: vec![span],
    })
}

/// The scrollbar's slider in a view `height` points tall, as its top and its length, when there
/// is history to scroll: its length the share of rows in view (at least 20), its place the
/// share scrolled.
pub(crate) fn scrollbar(frame: &Frame, height: f64) -> Option<(f64, f64)> {
    let bar = frame.scroll;
    if bar.total <= bar.len || bar.total == 0 {
        return None;
    }
    let share = |a: u64, b: u64| a as f64 / b as f64;
    let length = (share(bar.len, bar.total) * height)
        .floor()
        .max(20.0)
        .min(height)
        .round();
    let room = bar.total - bar.len;
    let top = (share(bar.offset.min(room), room) * (height - length)).round();
    Some((top, length))
}

/// The scrollbar's width, in points.
pub(crate) const SCROLLBAR_WIDTH: f64 = 14.0;

#[cfg(test)]
#[path = "overlay_tests.rs"]
mod tests;
