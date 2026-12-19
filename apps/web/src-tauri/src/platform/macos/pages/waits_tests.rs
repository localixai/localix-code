//! What waits on a page: answered once, lost when the page moves on, settled when it ends.

#![allow(clippy::unwrap_used)]

use serde_json::json;

use super::{MOST_WAITS, Waits};
use crate::platform::macos::pages::hands::Outcome;
use crate::platform::macos::pages::shot::Shooting;

fn said(told: impl serde::Serialize) -> serde_json::Value {
    serde_json::to_value(told).unwrap()
}

#[test]
fn a_call_is_answered_once_with_the_load_it_was_made_on() {
    let mut waits = Waits::default();
    assert!(waits.call("p", 4, Some("e-1".to_owned())).is_empty());
    assert!(waits.waits(4));
    let told = waits.answered("p", 4, Outcome::Reply(json!({ "ok": 1 })));
    assert_eq!(
        said(told),
        json!({ "kind": "hands", "id": "p", "ask": 4, "epoch": "e-1", "reply": { "ok": 1 } })
    );
    assert!(!waits.waits(4));
    assert_eq!(waits.answered("p", 4, Outcome::Lost(true)), None);
}

#[test]
fn a_reply_is_told_only_with_the_load_its_call_was_made_on() {
    let mut waits = Waits::default();
    assert!(waits.call("p", 4, Some("e-1".to_owned())).is_empty());
    // A reply carrying another load's word is no reply of this call: it keeps waiting.
    assert_eq!(
        waits.replied("p", 4, "e-0", Outcome::Reply(json!({ "ok": 0 }))),
        None
    );
    assert!(waits.waits(4));
    let told = waits.replied("p", 4, "e-1", Outcome::Reply(json!({ "ok": 1 })));
    assert_eq!(
        said(told),
        json!({ "kind": "hands", "id": "p", "ask": 4, "epoch": "e-1", "reply": { "ok": 1 } })
    );
    // A call made before any load carries back no word.
    assert!(waits.call("p", 5, None).is_empty());
    assert!(
        waits
            .replied("p", 5, "", Outcome::Reply(json!({})))
            .is_some()
    );
}

#[test]
fn a_navigation_makes_every_waiting_call_lost_and_leaves_pictures() {
    let mut waits = Waits::default();
    waits.call("p", 2, Some("e-1".to_owned()));
    waits.call("p", 1, None);
    waits.shot("p", 3);
    let told = waits.committed("p");
    assert_eq!(
        said(told),
        json!([
            { "kind": "hands", "id": "p", "ask": 1, "epoch": null, "lost": true },
            { "kind": "hands", "id": "p", "ask": 2, "epoch": "e-1", "lost": true },
        ])
    );
    assert!(waits.waits(3));
    // A reply of the old load that comes after is no answer any more.
    assert_eq!(waits.answered("p", 2, Outcome::Reply(json!({}))), None);
}

#[test]
fn a_picture_is_told_once() {
    let mut waits = Waits::default();
    waits.shot("p", 5);
    assert_eq!(
        said(waits.shot_taken("p", 5, Shooting::Error("no window".to_owned()))),
        json!({ "kind": "shot", "id": "p", "ask": 5, "error": "no window" })
    );
    assert_eq!(
        waits.shot_taken("p", 5, Shooting::Error(String::new())),
        None
    );
    // An ask that is a call is no picture.
    waits.call("p", 6, None);
    assert_eq!(
        waits.shot_taken("p", 6, Shooting::Error(String::new())),
        None
    );
}

#[test]
fn the_pages_end_settles_everything_that_waits() {
    let mut waits = Waits::default();
    waits.shot("p", 8);
    waits.call("p", 7, Some("e-2".to_owned()));
    assert_eq!(
        said(waits.ended("p", "the page closed")),
        json!([
            { "kind": "hands", "id": "p", "ask": 7, "epoch": "e-2", "error": "the page closed" },
            { "kind": "shot", "id": "p", "ask": 8, "error": "the page closed" },
        ])
    );
    assert!(waits.ended("p", "again").is_empty());
}

#[test]
fn waiting_asks_are_capped_and_evict_the_oldest() {
    let mut waits = Waits::default();
    for ask in 1..=(MOST_WAITS as u64) {
        assert!(waits.call("p", ask, Some("e-1".to_owned())).is_empty());
    }
    let evicted = waits.shot("p", (MOST_WAITS as u64) + 1);
    assert_eq!(
        said(evicted),
        json!([{
            "kind": "hands",
            "id": "p",
            "ask": 1,
            "epoch": "e-1",
            "error": "too many pending page requests",
        }])
    );
    assert!(!waits.waits(1));
    assert!(waits.waits((MOST_WAITS as u64) + 1));
}
