//! A picked element's evidence read back from the pick's post, held to the contract's limits
//! (`packages/contracts/src/context.ts`, `ELEMENT_LIMITS`, read as text and never built).

#![allow(clippy::unwrap_used)]

use serde_json::json;

use super::{LIMITS, Posted, posted_of};

fn post(element: &serde_json::Value) -> String {
    json!({ "kind": "picked", "ask": 7, "picked": {
        "element": element, "url": "https://shop.test/cart", "title": "Cart" } })
    .to_string()
}

fn button() -> serde_json::Value {
    json!({
        "role": "button", "name": "Pay now", "selector": "#pay",
        "text": "Pay now", "html": "<button id=\"pay\">Pay now</button>",
        "box": { "x": 24.0, "y": 310.5, "width": 120.0, "height": 36.0 },
        "viewport": { "width": 1280.0, "height": 800.0 }
    })
}

#[test]
fn a_picked_elements_evidence_is_read_whole() {
    let Posted::Picked { ask, picked } = posted_of(&post(&button())).unwrap();
    assert_eq!(ask, 7);
    let picked = picked.unwrap();
    assert_eq!(
        serde_json::to_value(&picked).unwrap(),
        json!({ "element": button(), "url": "https://shop.test/cart", "title": "Cart" })
    );
}

#[test]
fn each_part_is_cut_to_its_limit_and_a_cut_selector_is_none() {
    let mut long = button();
    long["name"] = json!("n".repeat(900));
    long["text"] = json!("t".repeat(900));
    long["html"] = json!("h".repeat(9000));
    long["selector"] = json!(format!("div > {}", "a".repeat(900)));
    let Posted::Picked { picked, .. } = posted_of(&post(&long)).unwrap();
    let element = picked.unwrap().element;
    assert_eq!(element.name.chars().count(), LIMITS.name);
    assert_eq!(element.text.chars().count(), LIMITS.text);
    assert_eq!(element.html.chars().count(), LIMITS.html);
    assert_eq!(
        element.selector, None,
        "a selector cut would find another element"
    );
}

#[test]
fn a_pick_given_up_and_what_is_not_ours_read_as_such() {
    let given_up = json!({ "kind": "picked", "ask": 8, "picked": null }).to_string();
    assert_eq!(
        posted_of(&given_up),
        Some(Posted::Picked {
            ask: 8,
            picked: None
        })
    );
    assert_eq!(posted_of(r#"{"kind":"other"}"#), None);
    assert_eq!(posted_of("not json"), None);
    let mut boxless = button();
    boxless["box"] = json!(null);
    assert_eq!(
        posted_of(&post(&boxless)),
        None,
        "evidence with no box is no evidence"
    );
}

#[test]
fn the_limits_are_the_contracts() {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../packages/contracts/src/context.ts"
    );
    let source = std::fs::read_to_string(path).unwrap();
    let block = source
        .split("export const ELEMENT_LIMITS = {")
        .nth(1)
        .unwrap();
    let block = block.split('}').next().unwrap();
    let limit = |name: &str| -> usize {
        let line = block
            .lines()
            .find(|line| line.trim().starts_with(&format!("{name}:")))
            .unwrap();
        line.split(':')
            .nth(1)
            .unwrap()
            .trim()
            .trim_end_matches(',')
            .parse()
            .unwrap()
    };
    assert_eq!(limit("text"), LIMITS.text);
    assert_eq!(limit("html"), LIMITS.html);
    assert_eq!(limit("name"), LIMITS.name);
    assert_eq!(limit("selector"), LIMITS.selector);
}
