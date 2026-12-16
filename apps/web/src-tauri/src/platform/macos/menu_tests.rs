//! Tests of the menu bar's pure part: a chord of the page's table as the menu's accelerator, a
//! row of places as one item per place, and which groups are menus of their own.

use super::{Asked, Entry, Group, accelerator, entries, own_groups, symbolled};

fn asked(id: &str, title: &str, keys: Option<&str>) -> Asked {
    Asked {
        id: id.into(),
        title: title.into(),
        keys: keys.map(Into::into),
    }
}

#[test]
fn a_chord_of_the_table_is_the_menus_accelerator() {
    assert_eq!(accelerator("cmd+o").as_deref(), Some("Cmd+O"));
    assert_eq!(accelerator("ctrl+cmd+p").as_deref(), Some("Ctrl+Cmd+P"));
    assert_eq!(accelerator("cmd+shift+]").as_deref(), Some("Cmd+Shift+]"));
    assert_eq!(accelerator("ctrl+`").as_deref(), Some("Ctrl+`"));
    assert_eq!(accelerator("cmd+,").as_deref(), Some("Cmd+,"));
    assert_eq!(
        accelerator("alt+cmd+up").as_deref(),
        Some("Alt+Cmd+ArrowUp")
    );
    // What the grammar does not know is no accelerator: the item is still there, keyless.
    assert_eq!(accelerator("hyper+k"), None);
    assert_eq!(accelerator("cmd+pageup"), None);
}

#[test]
fn a_row_of_places_is_an_item_for_each_and_a_key_taken_off_stays_a_click_away() {
    let row = entries(&asked(
        "tab-place",
        "Show a Tab by Its Place",
        Some("cmd+digit"),
    ));
    assert_eq!(row.len(), 8);
    assert_eq!(
        row.first(),
        Some(&Entry {
            id: "tab-place:1".into(),
            title: "Show Tab 1".into(),
            keys: Some("Cmd+1".into()),
        })
    );
    let off = entries(&asked("search", "Search…", None));
    assert_eq!(
        off,
        vec![Entry {
            id: "search".into(),
            title: "Search…".into(),
            keys: None,
        }]
    );
}

#[test]
fn the_app_edit_and_window_groups_have_their_places_and_the_rest_are_menus() {
    let group = |title: &str| Group {
        title: title.into(),
        items: vec![],
    };
    let groups = [
        group("Project"),
        group("Tabs"),
        group("Window"),
        group("Localix Code"),
        group("Edit"),
    ];
    let own: Vec<&str> = own_groups(&groups).map(|g| g.title.as_str()).collect();
    assert_eq!(own, ["Project", "Tabs"]);
}

#[test]
fn the_app_menus_settings_and_quit_take_symbols_by_the_titles_they_show() {
    let app = Group {
        title: "Localix Code".into(),
        items: vec![
            asked("settings", "Settings…", Some("cmd+,")),
            asked("quit", "Quit Localix Code", Some("cmd+q")),
            asked("check-updates", "Check for Updates…", None),
        ],
    };
    assert_eq!(
        symbolled(Some(&app)),
        vec![
            ("Settings…".to_owned(), "gearshape"),
            ("Quit Localix Code".to_owned(), "xmark.rectangle"),
        ]
    );
    assert!(symbolled(None).is_empty());
}
