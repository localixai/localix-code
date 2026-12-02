//! Tests of `choice`.

use super::*;

#[test]
fn a_pages_menu_reads_as_items_lines_and_submenus_counted_in_order() {
    let entries: Vec<Entry> = serde_json::from_str(
        r#"[{"label":"Open"},{"line":true},
            {"label":"Move To","items":[{"label":"Todo","marked":true},{"label":"Done","off":true}]},
            {"label":"Paste"}]"#,
    )
    .unwrap();
    let labels: Vec<&str> = (flat(&entries).into_iter())
        .map(|entry| match entry {
            Entry::Item { label, .. } => label.as_str(),
            Entry::Sub { .. } | Entry::Head { .. } | Entry::Line { .. } => "",
        })
        .collect();
    assert_eq!(labels, ["Open", "Todo", "Done", "Paste"]);
    assert!(matches!(
        flat(&entries)[1],
        Entry::Item { marked: true, .. }
    ));
}

#[test]
fn labels_make_items_with_one_checked() {
    let made = items(&["Page", "Terminal"], Some(1));
    assert!(matches!(&made[1], Entry::Item { marked: true, .. }));
    assert!(matches!(&made[0], Entry::Item { marked: false, .. }));
}

#[test]
fn a_pages_item_may_show_its_keys() {
    let entries: Vec<Entry> =
        serde_json::from_str(r#"[{"label":"Copy","key":"cmd+c"},{"label":"Open"}]"#).unwrap();
    assert!(matches!(&entries[0], Entry::Item { key: Some(key), .. } if key == "cmd+c"));
    assert!(matches!(&entries[1], Entry::Item { key: None, .. }));
}

/// A page's model menu: a heading per agent, a second line under a model, the chosen one opened
/// over the button; a heading is no item, so a pick's place counts past it.
#[test]
fn a_heading_a_detail_and_the_item_the_menu_opens_over() {
    let entries: Vec<Entry> = serde_json::from_str(
        r#"[{"head":"Claude"},{"label":"Opus","detail":"For complex work"},
            {"label":"Sonnet","marked":true,"here":true},{"line":true},
            {"label":"Codex","items":[{"head":"Codex"},{"label":"GPT"}]}]"#,
    )
    .unwrap();
    assert!(matches!(&entries[0], Entry::Head { head } if head == "Claude"));
    assert!(
        matches!(&entries[1], Entry::Item { detail: Some(detail), here: false, .. } if detail == "For complex work")
    );
    assert!(matches!(
        &entries[2],
        Entry::Item {
            marked: true,
            here: true,
            ..
        }
    ));
    assert_eq!(flat(&entries).len(), 3);
    assert_eq!(here(&entries), Some(1));
    let none: Vec<Entry> = serde_json::from_str(
        r#"[{"label":"A"},{"label":"B","items":[{"label":"C","here":true}]}]"#,
    )
    .unwrap();
    assert_eq!(
        here(&none),
        None,
        "an item of a submenu is not the one the menu opens over"
    );
}

#[test]
fn a_submenu_may_be_checked_as_the_one_its_choice_is_under() {
    let entries: Vec<Entry> = serde_json::from_str(
        r#"[{"label":"Claude","marked":true,"items":[{"label":"Opus","marked":true}]},
            {"label":"Codex","items":[{"label":"GPT"}]}]"#,
    )
    .unwrap();
    assert!(matches!(&entries[0], Entry::Sub { marked: true, .. }));
    assert!(matches!(&entries[1], Entry::Sub { marked: false, .. }));
    assert_eq!(flat(&entries).len(), 2);
}
