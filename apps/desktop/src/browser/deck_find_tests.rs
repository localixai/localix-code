//! Tests of find in what the window shows: which tab finds, and what a terminal's row keeps.

use super::*;

#[test]
fn a_live_terminal_finds_in_its_text() {
    let live = Some((Held::Live, "term", false));
    assert_eq!(finder(Shown::Term(2), live), Some(Finder::Panel(2)));
}

#[test]
fn a_page_that_finds_in_itself_takes_the_window_s_find() {
    // The chat: its own find row, over what it shows; closed or out of the window, nothing.
    let chat = |held| Some((held, "chat", true));
    assert_eq!(
        finder(Shown::Term(9), chat(Held::Live)),
        Some(Finder::Own(9))
    );
    assert_eq!(finder(Shown::Term(9), chat(Held::Hidden)), None);
    assert_eq!(finder(Shown::Term(9), chat(Held::Ended)), None);
}

#[test]
fn nothing_else_finds() {
    // A board or Settings (their own kinds), a terminal closed or ended, one not in the window,
    // no tab at all.
    let board = Some((Held::Live, "board", false));
    assert_eq!(finder(Shown::Term(1 << 24), board), None);
    assert_eq!(
        finder(Shown::Term(2), Some((Held::Ended, "term", false))),
        None
    );
    assert_eq!(
        finder(Shown::Term(2), Some((Held::Hidden, "term", false))),
        None
    );
    assert_eq!(finder(Shown::Term(2), None), None);
    assert_eq!(finder(Shown::Nothing, None), None);
}

#[test]
fn a_terminals_row_counts_what_its_own_find_says_at_once() {
    let mut sought = Sought::default();
    sought.asked("привет", "#0a84ff");
    assert_eq!(
        step_of(Seeking::Type, "привет", &sought),
        FindStep::Needle("привет".into())
    );
    assert_eq!(step_of(Seeking::Next, "привет", &sought), FindStep::Next);
    assert_eq!(
        step_of(Seeking::Previous, "привет", &sought),
        FindStep::Previous
    );
    // A step typed over the query finds it anew.
    assert_eq!(
        step_of(Seeking::Next, "пока", &sought),
        FindStep::Needle("пока".into())
    );
    sought.counted(Count { at: 2, total: 7 });
    let term = Key(5);
    assert_eq!(
        sought.told(term),
        json!({ "tab": "t5", "term": true, "query": "привет", "at": 1, "of": 7 })
    );
    sought.counted(Count { at: 0, total: 0 });
    assert_eq!(
        (
            sought.told(term)["at"].clone(),
            sought.told(term)["of"].clone()
        ),
        (json!(-1), json!(0))
    );
}

#[test]
fn a_terminals_find_row_lies_across_the_foot_of_its_pane() {
    let pane = Rect::new(200.0, 52.0, 600.0, 400.0);
    assert_eq!(row_under(pane), Rect::new(200.0, 412.0, 600.0, FIND_ROW));
}

#[test]
fn the_row_is_as_tall_as_the_sheet_draws_it() {
    let sheet = include_str!("frame.css");
    assert!(sheet.contains(&format!(":where(.finds){{height:{FIND_ROW}px;")));
}
