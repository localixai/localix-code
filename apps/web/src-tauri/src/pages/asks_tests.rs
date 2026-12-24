//! What the ui asks of a page, read as `tauri-pages.ts` sends it.

#![allow(clippy::unwrap_used)]

use super::{Going, Named, Opening, Place};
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
fn a_place_is_its_rectangle() {
    let place: Place = serde_json::from_str(r#"{"x":1,"y":2,"width":3,"height":4}"#).unwrap();
    assert_eq!(
        place.rect,
        Rect {
            x: 1.0,
            y: 2.0,
            width: 3.0,
            height: 4.0
        }
    );
}

#[test]
fn a_place_says_what_the_ui_has_over_the_page() {
    let bare: Place = serde_json::from_str(r#"{"x":1,"y":2,"width":3,"height":4}"#).unwrap();
    assert!(bare.cuts.is_empty() && !bare.still && !bare.dim);
    let under: Place = serde_json::from_str(
        r#"{"x":0,"y":0,"width":800,"height":600,"still":true,"dim":true,
            "cuts":[{"x":10,"y":20,"width":30,"height":40,"radius":12}]}"#,
    )
    .unwrap();
    assert!(under.still && under.dim);
    assert_eq!(
        under.cuts,
        [Opening {
            rect: Rect {
                x: 10.0,
                y: 20.0,
                width: 30.0,
                height: 40.0
            },
            radius: 12.0
        }]
    );
}
