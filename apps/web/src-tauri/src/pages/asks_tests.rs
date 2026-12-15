//! What the ui asks of a page, read as `tauri-pages.ts` sends it.

#![allow(clippy::unwrap_used)]

use super::{Going, Named, Place};
use crate::pages::geometry::Rect;

#[test]
fn a_step_and_an_address_are_told_apart() {
    let step: Going = serde_json::from_str(r#""reload""#).unwrap();
    assert!(matches!(step, Going::Step(Named::Reload)));
    let typed: Going = serde_json::from_str(r#"{"url":"https://a.test/"}"#).unwrap();
    assert!(matches!(typed, Going::Address { url } if url == "https://a.test/"));
    assert!(serde_json::from_str::<Going>(r#""sideways""#).is_err());
}

#[test]
fn each_step_has_the_word_androids_view_takes() {
    let words: Vec<&str> = [Named::Back, Named::Forward, Named::Reload, Named::Stop]
        .into_iter()
        .map(Named::word)
        .collect();
    assert_eq!(words, ["back", "forward", "reload", "stop"]);
}

#[test]
fn a_place_is_its_rectangle_and_revision() {
    let place: Place =
        serde_json::from_str(r#"{"x":1,"y":2,"width":3,"height":4,"revision":9}"#).unwrap();
    assert_eq!(place.revision, 9);
    assert_eq!(
        place.rect(),
        Rect {
            x: 1.0,
            y: 2.0,
            width: 3.0,
            height: 4.0
        }
    );
}
