//! Tests of what a session keeps while the person is in another: the document they picked in it
//! stays the one in sight there, whatever its agent opens meanwhile, so coming back shows it.

use std::sync::Arc;

use serde_json::json;

use super::super::tests::{caller, desk_on};
use super::super::{Call, Desk};
use crate::browser::Asked;
use crate::layout;
use crate::testing::Scratch;

/// The tab of pane `key`: the panes in sight, and the one in focus, by their keys.
fn sight(desk: &Desk, key: &str) -> (Vec<String>, Option<String>) {
    let keys = crate::lock(&desk.ledger).clone();
    let name = |row: i64| {
        (keys.iter())
            .find(|(_, (kept, _))| *kept == row)
            .map_or_else(|| format!("#{row}"), |(key, _)| key.clone())
    };
    let row = keys[key].0;
    let tab = (desk.feed.store())
        .read(|db| Ok(layout::tab(db, layout::tab_of(db, row)?.unwrap())?.unwrap()))
        .unwrap();
    let panes = tab.tree.visible().into_iter().map(name).collect();
    (panes, tab.focused.map(name))
}

/// File `name` opened by `call`: its key.
fn file(desk: &Desk, call: &Call, name: &str) -> String {
    let said = (desk.window(
        call,
        &json!({"action": "open", "kind": "file", "path": name}),
    ))
    .unwrap();
    let key = said.split_whitespace().next().unwrap_or_default();
    key.trim_end_matches(':').to_string()
}

#[test]
fn a_document_the_person_picked_stays_in_sight_while_they_are_in_another_session() {
    let store = Arc::new(crate::store::Store::memory().unwrap());
    let (desk, scratch) = (desk_on(store), Scratch::new());
    for name in ["a.rs", "b.rs", "c.rs"] {
        scratch.file(name, "fn main() {}\n");
    }
    let mine = caller(&desk, scratch.path(), None);
    let person = Call {
        person: true,
        ..mine.call()
    };
    let group = crate::projects::key(person.project.id);
    // Session A: a terminal, and two files its agent opened; the person reads the first.
    desk.person_does(&person, &group, &Asked::Terminal(None))
        .unwrap();
    let agent = Call {
        from: Some("t1"),
        ..mine.call()
    };
    let first = file(&desk, &agent, "a.rs");
    file(&desk, &agent, "b.rs");
    desk.focused(&first).unwrap();
    assert_eq!(sight(&desk, "t1").1.as_deref(), Some(first.as_str()));
    // The person goes to session B.
    desk.person_does(&person, &group, &Asked::WorkSession)
        .unwrap();
    let other = (crate::lock(&desk.ledger).keys())
        .find(|key| key.starts_with('t') && *key != "t1")
        .cloned()
        .unwrap();
    desk.focused(&other).unwrap();
    // Meanwhile A's agent opens another file: it joins A's documents, behind the one picked.
    let third = file(&desk, &agent, "c.rs");
    let (panes, focused) = sight(&desk, "t1");
    assert_eq!(focused.as_deref(), Some(first.as_str()), "{panes:?}");
    assert!(
        panes.contains(&first) && !panes.contains(&third),
        "{panes:?}"
    );
    desk.shutdown();
}
