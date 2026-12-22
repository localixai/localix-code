//! Find in a terminal's history and screen, case folded for every script (Привет finds привет,
//! Straße finds STRASSE): the core's text read a row at a time, rows that wrap joined into the
//! line a program printed, each character kept with the cell it is in, so a match is known by its
//! cells. The matches are counted from the top; nothing is kept between two finds.

use ghostty_vt_sys as vt;

use super::Core;
use super::style::raw_row;
use super::text::width;
use crate::frame::Place;

/// Maximum find matches retained for one terminal search (S6).
const MAX_HITS: usize = 50_000;

/// `text` as it is looked in, its case folded when `fold`, into `out`: each character with the
/// index of the one it came from.
fn read_as(text: impl Iterator<Item = char>, fold: bool, out: &mut Vec<(char, usize)>) {
    out.clear();
    for (at, c) in text.enumerate() {
        match c {
            _ if !fold => out.push((c, at)),
            'ß' | 'ẞ' => out.extend([('s', at), ('s', at)]),
            'ς' => out.push(('σ', at)),
            _ => out.extend(c.to_lowercase().map(|lower| (lower, at))),
        }
    }
}

impl Core {
    /// Every match of `needle` in the history and screen, top to bottom, none overlapping: its
    /// first cell and its last. Case folded unless `case`; nothing for an empty needle. It keeps
    /// nothing, so each viewer of a terminal may look for its own.
    #[must_use]
    pub(crate) fn matches(&self, needle: &str, case: bool) -> Vec<(Place, Place)> {
        let mut hay = vec![];
        read_as(needle.chars(), !case, &mut hay);
        let needle: Vec<char> = hay.iter().map(|(c, _)| *c).collect();
        let mut hits = vec![];
        if !needle.is_empty() {
            self.lines(|line| {
                read_as(line.iter().map(|(c, _)| *c), !case, &mut hay);
                hits_in(line, &hay, &needle, &mut hits);
                hits.len() < MAX_HITS
            });
        }
        hits
    }

    /// Hands `take` the lines a program printed, from the top of the history to the end of the
    /// screen, each character with its cell, until it wants no more.
    fn lines(&self, mut take: impl FnMut(&[(char, Place)]) -> bool) {
        let total: usize = self.get(vt::TerminalData::TOTAL_ROWS);
        let columns = self.size().1;
        let last = u32::try_from(total.saturating_sub(1)).unwrap_or(u32::MAX);
        let text = self.rows_text(self.plain, vt::PointTag::SCREEN, 0, last);
        let mut line: Vec<(char, Place)> = vec![];
        for (row, words) in (0u64..).zip(text.split('\n')) {
            let mut column = 0u16;
            for c in words.chars() {
                line.push((c, Place { row, column }));
                column = column.saturating_add(width(c));
            }
            if self.wraps_on(row) {
                // The spaces a wrapped row ends with are part of its line.
                line.extend((column..columns).map(|column| (' ', Place { row, column })));
            } else {
                if !take(&line) {
                    return;
                }
                line.clear();
            }
        }
        take(&line);
    }

    /// Whether the row `row` of history goes on to the next.
    pub(super) fn wraps_on(&self, row: u64) -> bool {
        let Some(at) = self.screen_cell(u32::try_from(row).unwrap_or(u32::MAX), 0) else {
            return false;
        };
        let mut raw: vt::Row = 0;
        // SAFETY: a reference read just now, the terminal unchanged since; `raw` is written.
        let read = unsafe { vt::ghostty_grid_ref_row(&raw const at, &raw mut raw) };
        read == vt::Result::SUCCESS && raw_row(raw, vt::RowData::WRAP)
    }
}

/// Every match of `needle` in `line`, read as `hay`, none overlapping, added to `hits`.
fn hits_in(
    line: &[(char, Place)],
    hay: &[(char, usize)],
    needle: &[char],
    hits: &mut Vec<(Place, Place)>,
) {
    let mut at = 0;
    while at + needle.len() <= hay.len() && hits.len() < MAX_HITS {
        let found = (hay.get(at..at + needle.len()))
            .is_some_and(|window| window.iter().map(|(c, _)| c).eq(needle.iter()));
        if !found {
            at += 1;
            continue;
        }
        let first = hay.get(at).map(|(_, from)| *from);
        let last = hay.get(at + needle.len() - 1).map(|(_, from)| *from);
        if let (Some((_, from)), Some((c, to))) = (
            first.and_then(|i| line.get(i)),
            last.and_then(|i| line.get(i)),
        ) {
            let column = to.column.saturating_add(width(*c).max(1) - 1);
            hits.push((*from, Place { column, ..*to }));
        }
        at += needle.len();
    }
}

#[cfg(test)]
#[path = "find_tests.rs"]
mod tests;
