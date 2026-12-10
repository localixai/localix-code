//! Tests of `leads`: an event leads to what it is about, and to nothing where the window has no
//! way to it.

use serde_json::json;

use super::super::tests::shown;
use crate::desk::tests::{caller, desk};
use crate::testing::Scratch;

#[test]
fn a_session_waiting_outside_the_window_is_a_line_that_leads_nowhere() {
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), Some("me"));
    let me = mine.call();
    let ask = |words: &str| {
        let args = json!({"action": "interact", "ask": words});
        desk.window(&me, &args).unwrap();
    };
    ask("which branch?");

    let events = shown(&desk);
    assert_eq!(events.len(), 1, "{events:?}");
    // It runs in no tab of the window: there is nothing to show, only the line to dismiss.
    assert_eq!(events[0].labels(), ["Dismiss"]);
    // Going on takes it back.
    let args = json!({"action": "interact", "ask": ""});
    desk.window(&me, &args).unwrap();
    assert!(shown(&desk).is_empty());
    desk.shutdown();
}
