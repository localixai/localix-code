//! Tests of the tab menu's items: what each kind of tab offers.

use super::{Around, Item, beside, groups, own_file};
use crate::browser::strip::Key;

#[test]
fn a_tab_offers_its_projects_folder_and_a_terminal_in_it() {
    let menu = groups(Around {
        folder: true,
        others: false,
        right: true,
        split: None,
    });
    assert_eq!(
        menu,
        [
            vec![Item::NewTerminal, Item::Reveal],
            vec![Item::Close, Item::CloseRight],
        ]
    );
}

#[test]
fn a_tab_goes_beside_the_one_shown_and_a_half_makes_the_window_whole() {
    let beside = groups(Around {
        split: Some(false),
        ..Around::default()
    });
    assert!(beside.contains(&vec![Item::Split]), "{beside:?}");
    let half = groups(Around {
        split: Some(true),
        ..Around::default()
    });
    assert!(half.contains(&vec![Item::Unsplit]), "{half:?}");
}

#[test]
fn a_documents_other_tabs_are_the_documents_of_its_row() {
    // Its session's terminal and the other sessions are no tabs of its row: closing "the others"
    // from a file never closes a terminal.
    let rows = [Key(1), Key(2)];
    let stack = [
        Key(crate::browser::FILE + 1),
        Key(crate::browser::FILE + 2),
        Key(crate::browser::FILE + 3),
    ];
    let (others, right) = beside(stack[1], Some(&stack), &rows);
    assert_eq!(others, [stack[0], stack[2]]);
    assert_eq!(right, [stack[2]]);
    let (others, right) = beside(stack[2], Some(&stack), &rows);
    assert_eq!(others, [stack[0], stack[1]]);
    assert!(right.is_empty());
}

#[test]
fn a_sessions_other_tabs_are_the_rows_of_the_side() {
    // A session's documents close with it and are no tabs beside it: "the others" from a
    // terminal leaves its own files open.
    let rows = [Key(1), Key(2), Key(3)];
    let (others, right) = beside(Key(2), None, &rows);
    assert_eq!(others, [Key(1), Key(3)]);
    assert_eq!(right, [Key(3)]);
}

#[test]
fn a_files_own_place_is_its_path_in_its_project() {
    let project = std::path::Path::new("/work/shop");
    let file = Key(crate::browser::FILE + 1);
    assert_eq!(
        own_file(file, Some(project), "src/cart.rs"),
        Some(project.join("src/cart.rs"))
    );
    // A terminal has no file of its own, and a file with no project none known.
    assert_eq!(own_file(Key(1), Some(project), ""), None);
    assert_eq!(own_file(file, None, "src/cart.rs"), None);
}
