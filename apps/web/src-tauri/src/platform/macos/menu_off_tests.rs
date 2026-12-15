//! Tests of the greyed items' pure part: an item is greyed by its shortcut's id, a row of places
//! by the row's.

use super::{able, shortcut_of};

#[test]
fn an_item_is_greyed_by_its_shortcut() {
    let off = vec!["zoom".to_owned(), "tab-place".to_owned()];
    assert!(!able("zoom", &off));
    assert!(able("split-right", &off));
    assert!(!able("tab-place:3", &off));
    assert_eq!(shortcut_of("tab-place:3"), "tab-place");
    assert_eq!(shortcut_of("find-text"), "find-text");
}

#[test]
fn the_items_the_shell_does_itself_are_never_greyed() {
    let off = vec!["collapse".to_owned(), "quit".to_owned()];
    assert!(able("collapse", &off));
    assert!(able("quit", &off));
}
