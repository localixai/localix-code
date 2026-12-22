//! What the Mac's pages tell their window: a kind every system tells is told flat, as it is, beside
//! the hands' own kinds.

#![allow(clippy::unwrap_used)]

use localix_macos::pages::Failure;
use serde_json::json;

use super::{Told, crash_reason};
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

#[test]
fn webcontent_crash_settles_pending_waits_while_ordinary_load_errors_do_not() {
    let crash = Failure {
        domain: "LocalixPages".to_owned(),
        code: 1,
        said: "The page stopped working. Reload loads it again".to_owned(),
        url: None,
    };
    assert_eq!(
        crash_reason(&crash),
        Some("The page stopped working. Reload loads it again")
    );
    let cancelled = Failure {
        domain: "NSURLErrorDomain".to_owned(),
        code: -999,
        said: "cancelled".to_owned(),
        url: None,
    };
    assert_eq!(crash_reason(&cancelled), None);
}
