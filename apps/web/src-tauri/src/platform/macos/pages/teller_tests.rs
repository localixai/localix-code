//! What a page tells its window, as the window's page reads it.

#![allow(clippy::unwrap_used)]

use serde_json::json;

use super::Told;
use crate::platform::macos::pages::scripts::{Found, Picked};
use crate::platform::macos::pages::state::PageState;

#[test]
fn each_kind_is_told_as_the_page_reads_it() {
    let state = PageState {
        url: "https://example.com/".to_owned(),
        title: "Example".to_owned(),
        loading: true,
        back: false,
        forward: false,
        failed: None,
    };
    let said = |told: Told| serde_json::to_value(told).unwrap();
    assert_eq!(
        said(Told::State {
            id: "p".to_owned(),
            state
        }),
        json!({ "kind": "state", "id": "p", "state": {
            "url": "https://example.com/", "title": "Example", "loading": true,
            "back": false, "forward": false, "failed": null } })
    );
    assert_eq!(
        said(Told::New {
            id: "p".to_owned(),
            url: "https://a.test/".to_owned()
        }),
        json!({ "kind": "new", "id": "p", "url": "https://a.test/" })
    );
    assert_eq!(
        said(Told::Found {
            id: "p".to_owned(),
            ask: 3,
            found: Found { at: 1, total: 4 }
        }),
        json!({ "kind": "found", "id": "p", "ask": 3, "found": { "at": 1, "total": 4 } })
    );
    let picked = Picked {
        element: "link \"Help\"".to_owned(),
        url: "https://a.test/".to_owned(),
    };
    assert_eq!(
        said(Told::Picked {
            id: "p".to_owned(),
            ask: 4,
            picked: Some(picked)
        }),
        json!({ "kind": "picked", "id": "p", "ask": 4,
            "picked": { "element": "link \"Help\"", "url": "https://a.test/" } })
    );
}
