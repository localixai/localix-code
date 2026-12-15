//! What a page tells its window, as the window's page reads it: its state with the load it shows,
//! and what was picked with the page and the load it was picked on.

#![allow(clippy::unwrap_used)]

use serde_json::json;

use super::{PickedOn, Told};
use crate::platform::macos::pages::evidence::{Box, Evidence, Picked, Viewport};
use crate::platform::macos::pages::scripts::Found;
use crate::platform::macos::pages::state::PageState;

fn said(told: Told) -> serde_json::Value {
    serde_json::to_value(told).unwrap()
}

#[test]
fn a_state_is_told_with_its_epoch() {
    let state = PageState {
        url: "https://example.com/".to_owned(),
        title: "Example".to_owned(),
        loading: true,
        back: false,
        forward: false,
        failed: None,
        epoch: Some("e-1".to_owned()),
    };
    assert_eq!(
        said(Told::State {
            id: "p".to_owned(),
            state
        }),
        json!({ "kind": "state", "id": "p", "state": {
            "url": "https://example.com/", "title": "Example", "loading": true,
            "back": false, "forward": false, "failed": null, "epoch": "e-1" } })
    );
}

#[test]
fn a_new_window_and_a_find_are_told_by_their_kind() {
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
}

#[test]
fn a_pick_is_told_with_its_evidence_page_and_epoch() {
    let element = Evidence {
        role: "button".to_owned(),
        name: "Pay".to_owned(),
        selector: Some("#pay".to_owned()),
        text: "Pay".to_owned(),
        html: "<button id=\"pay\">Pay</button>".to_owned(),
        bounds: Box {
            x: 1.0,
            y: 2.0,
            width: 3.0,
            height: 4.0,
        },
        viewport: Viewport {
            width: 800.0,
            height: 600.0,
        },
    };
    let picked = Picked {
        element,
        url: "https://a.test/".to_owned(),
        title: "A".to_owned(),
    };
    let on = PickedOn {
        picked,
        epoch: Some("e-9".to_owned()),
    };
    assert_eq!(
        said(Told::Picked {
            id: "p".to_owned(),
            ask: 4,
            picked: Some(on)
        }),
        json!({ "kind": "picked", "id": "p", "ask": 4, "picked": {
            "element": { "role": "button", "name": "Pay", "selector": "#pay", "text": "Pay",
                "html": "<button id=\"pay\">Pay</button>",
                "box": { "x": 1.0, "y": 2.0, "width": 3.0, "height": 4.0 },
                "viewport": { "width": 800.0, "height": 600.0 } },
            "url": "https://a.test/", "title": "A", "epoch": "e-9" } })
    );
    assert_eq!(
        said(Told::Picked {
            id: "p".to_owned(),
            ask: 5,
            picked: None
        }),
        json!({ "kind": "picked", "id": "p", "ask": 5, "picked": null })
    );
}
