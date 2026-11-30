//! Tests of what a tab of the strip is pictured by: the file it shows, whose picture from the
//! tree it is given, or the coding agent its shell runs in front.

use super::super::{Item, Key, Marks, script, shown_file};
use super::none;

#[test]
fn a_tab_that_shows_a_file_is_given_that_files_picture() {
    assert_eq!(
        shown_file("file", false, "/p/src/parse.rs", "parse.rs").as_deref(),
        Some("parse.rs")
    );
    // A file's comparison, by the name its title begins with.
    assert_eq!(
        shown_file("git-diff", true, "", "lib.rs · Diff").as_deref(),
        Some("lib.rs")
    );
    assert_eq!(shown_file("chat", false, "", "Chat"), None);
    assert_eq!(shown_file("term", false, "", "parse.rs"), None);
}

#[test]
fn a_shell_running_an_agent_in_front_carries_its_mark() {
    // The person typed `codex` in the shell: the program in front says so, not the title.
    let items = [Item {
        key: Key::Term(4),
        title: "session 4 · shell".into(),
        detail: "okak@Mac:~".into(),
        group: "proj".into(),
        agent: Some("codex"),
        marks: Marks::default(),
        of: None,
        work: None,
        named: None,
    }];
    let drawn = script(&items, Key::Term(4), Some(true), &none());
    assert!(drawn.contains(r#""agent":"codex""#), "{drawn}");
    assert!(drawn.contains(r#""name":"Codex""#), "{drawn}");
}
