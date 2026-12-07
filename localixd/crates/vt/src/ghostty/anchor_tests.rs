//! Places that follow their cell, and what each viewer's selection and find are made of: an
//! anchor keeps its row as output scrolls it into the history and as a resize wraps it again; a
//! word, a line and everything are found by their ends; a selection put in between two places is
//! what is copied; a find keeps nothing and honours case when asked.

use localixd_contracts::time::Now;

use crate::frame::{CellPixels, Place, Selecting};
use crate::ghostty::Core;

fn at(row: u64, column: u16) -> Place {
    Place { row, column }
}

fn core(rows: u16, columns: u16, text: &str) -> Core {
    let mut core = Core::new(rows, columns).unwrap();
    core.feed(text.as_bytes(), Now::default());
    core
}

#[test]
fn an_anchor_keeps_its_row_as_output_scrolls_it_into_history() {
    let mut core = core(3, 20, "L0\r\nL1\r\nL2");
    let pinned = core.anchor(at(1, 0)).unwrap();
    core.feed(b"\r\nL3\r\nL4\r\nL5\r\nL6", Now::default());
    assert!(core.scrollbar().total > 3, "rows went into the history");
    assert_eq!(pinned.place(), Some(at(1, 0)));
    assert_eq!(core.matches("L1", true)[0].0, at(1, 0));
}

#[test]
fn an_anchor_follows_its_row_when_a_resize_wraps_lines_again() {
    let mut core = core(4, 10, "abcdefghijklmno\r\nmark");
    let mark = core.matches("mark", true)[0].0;
    assert_eq!(mark.row, 2, "the long line took two rows");
    let pinned = core.anchor(mark).unwrap();
    core.resize(4, 30, CellPixels::default()).unwrap();
    let now = core.matches("mark", true)[0].0;
    assert_eq!(now.row, 1, "the long line takes one row now");
    assert_eq!(pinned.place(), Some(now));
}

#[test]
fn an_anchor_outside_the_grid_is_none() {
    let core = core(3, 10, "x");
    assert!(core.anchor(at(99, 0)).is_none());
}

#[test]
fn a_word_a_line_and_everything_are_known_by_their_ends() {
    let core = core(4, 10, "hello world wide\r\nnext");
    assert_eq!(core.word(at(0, 1)), Some((at(0, 0), at(0, 4))));
    assert_eq!(
        core.word(at(0, 7)),
        Some((at(0, 6), at(1, 0))),
        "a word goes on over the wrap"
    );
    let (from, to) = core.line(at(1, 2)).unwrap();
    assert_eq!((from.row, to.row), (0, 1), "a wrapped line is one line");
    let (first, last) = core.everything().unwrap();
    assert_eq!(first, at(0, 0));
    assert!(last.row >= 2);
}

#[test]
fn what_is_selected_between_two_places_is_what_is_copied() {
    let mut core = core(3, 20, "one two three");
    core.select_between(Some((at(0, 4), at(0, 6))), Selecting::Text);
    assert_eq!(core.selection_text().as_deref(), Some("two"));
    core.select_between(None, Selecting::Text);
    assert_eq!(core.selection_text(), None);
}

#[test]
fn a_block_between_two_places_is_their_columns_in_each_row() {
    let mut core = core(3, 20, "abcdef\r\nghijkl\r\nmnopqr");
    core.select_between(Some((at(0, 1), at(2, 3))), Selecting::Block);
    assert_eq!(core.selection_text().as_deref(), Some("bcd\nhij\nnop"));
    core.select_between(Some((at(0, 1), at(2, 3))), Selecting::Text);
    assert_eq!(
        core.selection_text().as_deref(),
        Some("bcdef\nghijkl\nmnop")
    );
}

#[test]
fn a_find_of_its_own_honours_case_when_asked() {
    let core = core(3, 20, "Ab ab AB");
    assert_eq!(core.matches("ab", false).len(), 3);
    assert_eq!(core.matches("ab", true), vec![(at(0, 3), at(0, 4))]);
    assert_eq!(core.matches("", false), vec![]);
}
