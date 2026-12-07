//! Places in a terminal's history that follow their cell, and selections between places: what
//! lets every viewer of one terminal keep its own first row in view and its own selection. A
//! place a viewer pins (an [`Anchor`]) is a reference the library tracks: it moves with its row
//! as output scrolls it up, as a resize wraps it again, and reports nothing once the row is gone
//! with the oldest history. A selection is put in from two places just before a view draws or
//! copies it, so the library's one selection serves each viewer in turn.

use std::ptr;

use ghostty_vt_sys as vt;

use super::{Core, done};
use crate::frame::{Place, Selecting};

/// A place in a terminal's history that follows its cell.
pub struct Anchor {
    tracked: vt::TrackedGridRef,
}

// SAFETY: the tracked reference belongs to this handle alone and the library keeps no thread of
// its own for it; it is read only with its terminal, which one thread calls at a time.
unsafe impl Send for Anchor {}

impl Drop for Anchor {
    fn drop(&mut self) {
        // SAFETY: made by `ghostty_terminal_grid_ref_track`, freed once; valid to free even after
        // its terminal was.
        unsafe { vt::ghostty_tracked_grid_ref_free(self.tracked) };
    }
}

impl std::fmt::Debug for Anchor {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Anchor")
    }
}

impl Anchor {
    /// Where it is now; none once its row is gone.
    #[must_use]
    pub(crate) fn place(&self) -> Option<Place> {
        let mut at = vt::PointCoordinate { x: 0, y: 0 };
        // SAFETY: a live tracked reference of this terminal; `at` is written on success.
        let read = unsafe {
            vt::ghostty_tracked_grid_ref_point(self.tracked, vt::PointTag::SCREEN, &raw mut at)
        };
        done(read, "a tracked cell's place").ok()?;
        Some(Place {
            row: u64::from(at.y),
            column: at.x,
        })
    }
}

/// `at` as the library's point counted from the top of the history.
fn screen_point(at: Place) -> Option<vt::Point> {
    Some(vt::Point {
        tag: vt::PointTag::SCREEN,
        value: vt::PointValue {
            coordinate: vt::PointCoordinate {
                x: at.column,
                y: u32::try_from(at.row).ok()?,
            },
        },
    })
}

impl Core {
    /// A place pinned at `at`, which follows its cell from now on; none when `at` is outside the
    /// history and screen.
    pub(crate) fn anchor(&self, at: Place) -> Option<Anchor> {
        let point = screen_point(at)?;
        let mut tracked: vt::TrackedGridRef = ptr::null_mut();
        // SAFETY: a live terminal; `tracked` is written on success and null otherwise.
        let made =
            unsafe { vt::ghostty_terminal_grid_ref_track(self.term, point, &raw mut tracked) };
        done(made, "a tracked cell").ok()?;
        (!tracked.is_null()).then_some(Anchor { tracked })
    }

    /// The selection becomes the cells from `between.0` to `between.1`, both in; none clears it.
    pub(crate) fn select_between(&mut self, between: Option<(Place, Place)>, selecting: Selecting) {
        let cells = between.and_then(|(from, to)| Some((self.cell_at(from)?, self.cell_at(to)?)));
        match cells {
            Some((start, end)) => self.set_selection(Some(&vt::Selection {
                start,
                end,
                rectangle: selecting == Selecting::Block,
            })),
            None => self.set_selection(None),
        }
    }

    /// The word the cell at `at` is part of, from its first cell to its last.
    #[must_use]
    pub(crate) fn word(&self, at: Place) -> Option<(Place, Place)> {
        let options = vt::TerminalSelectWordOptions {
            ref_: self.cell_at(at)?,
            boundary_codepoints: ptr::null(),
            boundary_codepoints_len: 0,
            ..vt::sized!(vt::TerminalSelectWordOptions)
        };
        let mut word = empty();
        // SAFETY: the options and the reference are read during the call; `word` is written on
        // success, a snapshot read before the terminal changes.
        let made = unsafe {
            vt::ghostty_terminal_select_word(self.term, &raw const options, &raw mut word)
        };
        done(made, "a word").ok()?;
        self.ends(&word)
    }

    /// The line the cell at `at` is part of, rows it wrapped over included.
    #[must_use]
    pub(crate) fn line(&self, at: Place) -> Option<(Place, Place)> {
        let options = vt::TerminalSelectLineOptions {
            ref_: self.cell_at(at)?,
            whitespace: ptr::null(),
            whitespace_len: 0,
            semantic_prompt_boundary: false,
            ..vt::sized!(vt::TerminalSelectLineOptions)
        };
        let mut line = empty();
        // SAFETY: as for a word.
        let made = unsafe {
            vt::ghostty_terminal_select_line(self.term, &raw const options, &raw mut line)
        };
        done(made, "a line").ok()?;
        self.ends(&line)
    }

    /// The history and the screen, from the first cell to the last.
    #[must_use]
    pub(crate) fn everything(&self) -> Option<(Place, Place)> {
        let mut all = empty();
        // SAFETY: the selection is written on success, read before the terminal changes.
        let made = unsafe { vt::ghostty_terminal_select_all(self.term, &raw mut all) };
        done(made, "everything").ok()?;
        self.ends(&all)
    }

    fn cell_at(&self, at: Place) -> Option<vt::GridRef> {
        self.screen_cell(u32::try_from(at.row).ok()?, at.column)
    }

    /// The places a selection the library made starts and ends at.
    fn ends(&self, selection: &vt::Selection) -> Option<(Place, Place)> {
        Some((
            self.place_of(&selection.start)?,
            self.place_of(&selection.end)?,
        ))
    }

    fn place_of(&self, cell: &vt::GridRef) -> Option<Place> {
        let mut at = vt::PointCoordinate { x: 0, y: 0 };
        // SAFETY: a reference made of this terminal just now, unchanged since; `at` is written.
        let read = unsafe {
            vt::ghostty_terminal_point_from_grid_ref(
                self.term,
                ptr::from_ref(cell),
                vt::PointTag::SCREEN,
                &raw mut at,
            )
        };
        done(read, "a cell's place").ok()?;
        Some(Place {
            row: u64::from(at.y),
            column: at.x,
        })
    }
}

fn empty() -> vt::Selection {
    vt::Selection {
        start: vt::GridRef::default(),
        end: vt::GridRef::default(),
        rectangle: false,
    }
}

#[cfg(test)]
#[path = "anchor_tests.rs"]
mod tests;
