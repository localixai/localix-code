//! The find's and the pick's calls, and their answers read back within their bounds.

#![allow(clippy::unwrap_used)]

use super::{FindAsk, Found, Picked, Posted, find_call, found_of, pick_call, posted_of};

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
fn a_pick_is_called_under_its_ask_and_its_post_read_back() {
    assert!(pick_call(7).ends_with("(7)"));
    assert!(pick_call(7).contains("localixPages"));
    let body = r#"{"kind":"picked","ask":7,"picked":{"element":"button \"Pay\"","url":"https://shop.test/"}}"#;
    assert_eq!(
        posted_of(body),
        Some(Posted::Picked {
            ask: 7,
            picked: Some(Picked {
                element: "button \"Pay\"".to_owned(),
                url: "https://shop.test/".to_owned()
            })
        })
    );
    assert_eq!(
        posted_of(r#"{"kind":"picked","ask":8,"picked":null}"#),
        Some(Posted::Picked {
            ask: 8,
            picked: None
        })
    );
    let long = format!(
        r#"{{"kind":"picked","ask":9,"picked":{{"element":"{}","url":"u"}}}}"#,
        "x".repeat(900)
    );
    let Posted::Picked { picked, .. } = posted_of(&long).unwrap();
    assert_eq!(picked.unwrap().element.chars().count(), 300);
    assert_eq!(posted_of(r#"{"kind":"other"}"#), None);
    assert_eq!(posted_of("not json"), None);
}
