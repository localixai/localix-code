//! What the Mac's pages tell their window: a kind every system tells is told flat, as it is, beside
//! the hands' own kinds.

#![allow(clippy::unwrap_used)]

use serde_json::json;

use super::Told;
use crate::pages::told::Told as PageTold;

#[test]
fn a_kind_every_system_tells_is_told_as_it_is() {
    let told = Told::Page(PageTold::New {
        id: "p".to_owned(),
        url: "https://a.test/".to_owned(),
    });
    assert_eq!(
        serde_json::to_value(told).unwrap(),
        json!({ "kind": "new", "id": "p", "url": "https://a.test/" })
    );
}
