//! Find over the history and the screen: case folded in every script, matches in order from the
//! top of the history and never overlapping, found across a wrapped line with the cells they are
//! in, and no more of them than a find keeps.

use localixd_contracts::time::Now;

use super::MAX_HITS;
use crate::frame::Place;
use crate::ghostty::Core;

fn core(rows: u16, columns: u16, text: &str) -> Core {
    let mut core = Core::new(rows, columns).unwrap();
    core.feed(text.as_bytes(), Now::default());
    core
}

/// The matches of `needle`, case folded: the row and column of each one's first cell and last.
fn found(core: &Core, needle: &str) -> Vec<((u64, u16), (u64, u16))> {
    let at = |place: Place| (place.row, place.column);
    (core.matches(needle, false).into_iter())
        .map(|(from, to)| (at(from), at(to)))
        .collect()
}

#[test]
fn case_is_folded_in_every_script() {
    let core = core(4, 30, "Привет мир\r\nSTRASSE Straße\r\nNo match");
    assert_eq!(found(&core, "привет"), [((0, 0), (0, 5))]);
    assert_eq!(
        found(&core, "strasse"),
        [((1, 0), (1, 6)), ((1, 8), (1, 13))],
        "ß folds to ss"
    );
    assert_eq!(found(&core, "MATCH"), [((2, 3), (2, 7))]);
    assert_eq!(found(&core, "absent"), []);
}

#[test]
fn a_match_across_a_wrapped_line_and_wide_characters() {
    let core = core(4, 6, "abcdneedle 日本語\r\n");
    assert_eq!(found(&core, "needle"), [((0, 4), (1, 3))]);
    assert_eq!(
        found(&core, "本"),
        [((2, 2), (2, 3))],
        "a wide character's two cells"
    );
    // One column was left for a character two wide: blank, and part of the line.
    assert_eq!(found(&core, "e  日"), [((1, 3), (2, 1))]);
    assert_eq!(found(&core, "e 日"), []);
}

#[test]
fn the_spaces_a_wrapped_row_ends_with_are_part_of_its_line() {
    let core = core(3, 5, "ab   cd\r\nef");
    assert_eq!(found(&core, "b   c"), [((0, 1), (1, 0))]);
    assert_eq!(found(&core, "d e"), [], "a line's end is not a space");
}

#[test]
fn matches_come_in_order_from_the_history_to_the_last_row_and_never_overlap() {
    let between = "a line\r\n".repeat(20);
    let text = format!("aaaa top\r\n{between}the last row wraps to aa");
    let core = core(4, 12, &text);
    assert_eq!(
        found(&core, "aa"),
        [((0, 0), (0, 1)), ((0, 2), (0, 3)), ((22, 10), (22, 11))]
    );
}

#[test]
fn no_more_matches_are_kept_than_a_find_keeps() {
    let core = core(4, 20, &"xxxxxxxxxx\r\n".repeat(6_000));
    let hits = core.matches("x", false);
    assert_eq!(hits.len(), MAX_HITS);
    assert_eq!(hits.last().unwrap().0.row, 4_999, "the first ones");
}
