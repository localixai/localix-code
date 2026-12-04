//! Tests of `made`: a kind that draws itself, as an agent calls it over a desk with no window.

use std::sync::Arc;

use serde_json::json;

use super::super::tests::{caller, desk};
use crate::kind::testing::Echo;
use crate::testing::Scratch;

#[test]
fn a_kind_the_desk_never_named_is_opened_told_read_listed_and_closed() {
    let echo = Echo::installed();
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let me = mine.call();
    let opened = desk
        .window(&me, &json!({"action": "open", "kind": "echo"}))
        .unwrap();
    assert!(opened.contains("x1 (echo): 0 heard"), "{opened}");
    let told = desk
        .window(
            &me,
            &json!({"action": "interact", "tab": "x1", "say": "hi"}),
        )
        .unwrap();
    assert!(told.starts_with("x1: said hi"), "{told}");
    assert_eq!(echo.heard(), ["call hi"]);
    let read = desk
        .window(&me, &json!({"action": "interact", "tab": "x1"}))
        .unwrap();
    assert!(read.contains("echo: call hi"), "{read}");
    let listed = desk.window(&me, &json!({"action": "list"})).unwrap();
    assert!(listed.contains("x1 (echo) in tab 1: 1 heard"), "{listed}");
    let closed = desk
        .window(&me, &json!({"action": "close", "tab": "x1"}))
        .unwrap();
    assert_eq!(closed, "Closed x1.");
    // What the kind kept for the tab (a program it started) ends with it.
    assert_eq!(echo.heard(), ["call hi", "closed x1"]);
    let gone = desk.window(&me, &json!({"action": "list"})).unwrap();
    assert_eq!(gone, "No tabs open.");
}

#[test]
fn a_project_has_one_tab_of_a_kind_and_a_closed_one_opens_under_a_new_key() {
    let _echo = Echo::installed();
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let me = mine.call();
    let open = json!({"action": "open", "kind": "echo"});
    assert!(desk.window(&me, &open).unwrap().contains("x1 (echo)"));
    assert!(desk.window(&me, &open).unwrap().contains("x1 (echo)"));
    desk.window(&me, &json!({"action": "close", "tab": "x1"}))
        .unwrap();
    assert!(desk.window(&me, &open).unwrap().contains("x2 (echo)"));
}

#[test]
fn a_field_of_another_kind_is_refused_on_its_tab_with_how_it_is_acted_on() {
    let _echo = Echo::installed();
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let me = mine.call();
    desk.window(&me, &json!({"action": "open", "kind": "echo"}))
        .unwrap();
    let refused = desk
        .window(
            &me,
            &json!({"action": "interact", "tab": "x1", "click": "e1"}),
        )
        .unwrap_err();
    let why = refused.message();
    assert!(why.contains("a echo tab takes no `click`"), "{why}");
    assert!(why.contains("An echo is told with `say`."), "{why}");
}

#[test]
fn what_the_kind_refuses_is_the_calls_failure() {
    let _echo = Echo::installed();
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let me = mine.call();
    desk.window(&me, &json!({"action": "open", "kind": "echo"}))
        .unwrap();
    let refused = desk
        .window(&me, &json!({"action": "interact", "tab": "x1", "say": 4}))
        .unwrap_err();
    assert!(
        refused.message().contains("`say` takes a string"),
        "{refused:?}"
    );
}

#[test]
fn the_tool_says_the_kind_in_its_schema_and_its_guide_and_none_without_it() {
    let bare = super::super::schema().to_string();
    assert!(!bare.contains("echo"), "{bare}");
    let _echo = Echo::installed();
    let schema = super::super::schema();
    let kinds = schema["properties"]["kind"]["enum"].to_string();
    assert!(kinds.contains("\"echo\""), "{kinds}");
    assert_eq!(schema["properties"]["say"]["type"], "string");
    let guide = super::super::description();
    assert!(
        guide.contains("- echo: Says back what it is told with `say`, in `x` tabs."),
        "{guide}"
    );
}

#[test]
fn another_project_does_not_reach_the_tab() {
    let _echo = Echo::installed();
    let (desk, one, two) = (desk(), Scratch::new(), Scratch::new());
    let (mine, theirs) = (
        caller(&desk, one.path(), None),
        caller(&desk, two.path(), None),
    );
    desk.window(&mine.call(), &json!({"action": "open", "kind": "echo"}))
        .unwrap();
    let refused = desk
        .window(
            &theirs.call(),
            &json!({"action": "interact", "tab": "x1", "say": "hi"}),
        )
        .unwrap_err();
    assert!(refused.message().contains("there is no tab x1 among yours"));
}

/// A kind whose tabs are documents, as a chat's are.
static NOTE: crate::kind::About = crate::kind::About {
    id: "note",
    letter: 'y',
    document: true,
    ..crate::kind::testing::ECHO
};

#[test]
fn a_document_kind_opens_a_new_tab_each_time_in_the_session_beside_its_terminal() {
    crate::kind::install(vec![Echo::of(&NOTE)]);
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let me = mine.call();
    let opened = desk
        .window(
            &me,
            &json!({"action": "open", "kind": "terminal", "command": "sleep 30", "yield_ms": 200}),
        )
        .unwrap();
    assert!(opened.contains("t1 (terminal)"), "{opened}");
    let open = json!({"action": "open", "kind": "note", "beside": "t1"});
    assert!(desk.window(&me, &open).unwrap().contains("y1 (note)"));
    assert!(desk.window(&me, &open).unwrap().contains("y2 (note)"));
    // Both are documents of t1's session: a stack in its tab, not tabs of their own.
    let row = |key: &str| crate::lock(&desk.ledger)[key].0;
    let tab = (desk.feed.store())
        .read(|db| {
            let id = crate::layout::tab_of(db, row("t1"))?.unwrap();
            Ok(crate::layout::tab(db, id)?.unwrap())
        })
        .unwrap();
    let stacked = tab.tree.stacked();
    assert!(
        stacked.contains(&row("y1")) && stacked.contains(&row("y2")),
        "{stacked:?}"
    );
    desk.window(&me, &json!({"action": "close", "tab": "t1"}))
        .unwrap();
}

#[test]
fn a_kind_that_is_the_persons_alone_is_not_offered_and_a_tools_call_on_it_is_refused() {
    let echo = Arc::new(Echo {
        personal: true,
        ..Echo::default()
    });
    crate::kind::install(vec![Arc::clone(&echo) as Arc<dyn crate::kind::Kind>]);
    assert!(crate::kind::tooled().is_empty());
    assert!(crate::desk::schema()["properties"].get("say").is_none());
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let refused = (desk.window(&mine.call(), &json!({"action": "open", "kind": "echo"}))).unwrap();
    assert!(
        refused.contains("not opened: the Echo is the person's alone"),
        "{refused}"
    );
    assert!(echo.heard().is_empty());
}
