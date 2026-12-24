//! The find's and the pick's calls, and their answers read back within their bounds.

#![allow(clippy::unwrap_used)]

use super::{FindAsk, Found, cover_call, find_call, found_of, pick_call};
use crate::pages::geometry::Rect;

#[test]
fn the_find_is_called_with_the_uis_ask() {
    let ask: FindAsk =
        serde_json::from_str(r#"{"type":"query","text":"a\"b","matchCase":true}"#).unwrap();
    assert_eq!(
        ask,
        FindAsk::Query {
            text: "a\"b".to_owned(),
            match_case: true
        }
    );
    let call = find_call(&ask);
    assert!(
        call.ends_with(r#"({"type":"query","text":"a\"b","matchCase":true})"#),
        "{call}"
    );
    assert!(call.contains("CSS.highlights"));
    assert!(find_call(&FindAsk::Step { back: true }).ends_with(r#"({"type":"step","back":true})"#));
    assert!(find_call(&FindAsk::Close).ends_with(r#"({"type":"close"})"#));
}

#[test]
fn a_finds_answer_is_held_to_its_bounds() {
    assert_eq!(
        found_of(r#"{"at":3,"total":12}"#),
        Some(Found { at: 3, total: 12 })
    );
    assert_eq!(
        found_of(r#"{"at":5000,"total":5000}"#),
        Some(Found {
            at: 1000,
            total: 1000
        })
    );
    assert_eq!(found_of("null"), None);
    assert_eq!(found_of(r#"{"at":-1,"total":2}"#), None);
}

#[test]
fn a_pick_is_called_under_its_ask_with_its_way_back() {
    let call = pick_call(7, "(body) => globalThis.localixPages.postMessage(body)");
    assert!(call.ends_with(", (body) => globalThis.localixPages.postMessage(body))"));
    assert!(
        call.contains("(7, /**"),
        "the ask, then the evidence's function: {}",
        &call[..40]
    );
    assert!(call.contains("ElementEvidence"));
}

#[test]
fn what_the_ui_stands_over_is_told_as_boxes() {
    let cover = Rect {
        x: 1.0,
        y: 2.5,
        width: 3.0,
        height: 4.0,
    };
    let call = cover_call(&[cover]);
    assert!(
        call.starts_with(
            r#"globalThis.localixCovers = [{"x":1.0,"y":2.5,"width":3.0,"height":4.0}];"#
        ),
        "{call}"
    );
    assert!(cover_call(&[]).starts_with("globalThis.localixCovers = [];"));
}
