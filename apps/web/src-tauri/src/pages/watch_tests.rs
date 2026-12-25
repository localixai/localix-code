//! One page on Android as the shell keeps it: what its view says turned into what its window is
//! told, a pick answered only from the page it was asked of, and a new window opened as a tab.

#![allow(clippy::unwrap_used)]

use serde_json::{Value, json};

use super::{MOST_POSTED, Watch};
use crate::pages::heard::Heard;
use crate::pages::state::{Facts, Unloaded};
use crate::pages::told::Told;

fn said(told: &[Told]) -> Vec<Value> {
    told.iter()
        .map(|one| serde_json::to_value(one).unwrap())
        .collect()
}

fn at(url: &str) -> Heard {
    Heard::Changed(Facts {
        url: url.to_owned(),
        title: "Shop".to_owned(),
        loading: false,
        back: false,
        forward: false,
    })
}

fn pick_post(ask: u64) -> String {
    json!({ "kind": "picked", "ask": ask, "picked": { "element": {
        "role": "button", "name": "Pay", "selector": "#pay", "text": "Pay",
        "html": "<button id=\"pay\">Pay</button>",
        "box": { "x": 1.0, "y": 2.0, "width": 3.0, "height": 4.0 },
        "viewport": { "width": 400.0, "height": 800.0 } },
        "url": "https://shop.test/cart", "title": "Cart" } })
    .to_string()
}

fn posted(ask: u64, origin: &str) -> Heard {
    Heard::Posted {
        body: pick_post(ask),
        origin: origin.to_owned(),
    }
}

fn loaded(url: &str) -> Watch {
    let mut watch = Watch::new("p");
    watch.heard(Heard::Committed);
    watch.heard(at(url));
    watch
}

/// The view came to a file.
fn apk() -> Heard {
    Heard::Download {
        url: "https://shop.test/app.apk".to_owned(),
        name: "app.apk".to_owned(),
    }
}

#[test]
fn a_change_is_told_as_the_pages_state_on_its_load() {
    let mut watch = Watch::new("p");
    assert!(watch.heard(Heard::Started).is_empty());
    assert!(watch.heard(Heard::Committed).is_empty());
    let told = said(&watch.heard(at("https://shop.test/")));
    assert_eq!(told.len(), 1);
    assert_eq!(told[0]["kind"], "state");
    assert_eq!(told[0]["state"]["url"], "https://shop.test/");
    assert!(told[0]["state"]["epoch"].is_string());
}

#[test]
fn a_failure_and_a_download_are_told_until_the_next_load() {
    let mut watch = loaded("https://shop.test/");
    let told = said(&watch.heard(Heard::Failed {
        code: -2,
        said: "net::ERR_NAME_NOT_RESOLVED".to_owned(),
    }));
    assert_eq!(
        told[0]["state"]["failed"],
        "No site was found at this address."
    );
    let told = said(&watch.heard(at("https://shop.test/")));
    assert_eq!(
        told[0]["state"]["failed"],
        "No site was found at this address."
    );
    watch.going();
    let told = said(&watch.heard(at("https://shop.test/")));
    assert_eq!(told[0]["state"]["failed"], Value::Null);
    assert_eq!(
        told[0]["state"]["epoch"],
        Value::Null,
        "the system's error page is not shown while the address is tried again"
    );
    watch.heard(Heard::Committed);
    let told = said(&watch.heard(apk()));
    assert_eq!(told[0]["state"]["failed"], Value::Null, "the page stays");
    assert_eq!(
        told[1],
        json!({ "kind": "file", "id": "p", "url": "https://shop.test/app.apk", "name": "app.apk" })
    );
}

#[test]
fn an_address_refused_is_told_with_why() {
    let mut watch = Watch::new("p");
    let told = said(&[watch.unloaded("intent://x", Unloaded::NotWeb)]);
    assert_eq!(told[0]["state"]["url"], "intent://x");
    assert!(
        told[0]["state"]["failed"]
            .as_str()
            .unwrap()
            .contains("http and https")
    );
}

#[test]
fn a_new_window_is_a_page_tab_for_a_web_address_alone() {
    let mut watch = loaded("https://shop.test/");
    let told = said(&watch.heard(Heard::Window {
        url: "https://help.test/".to_owned(),
    }));
    assert_eq!(
        told,
        vec![json!({ "kind": "new", "id": "p", "url": "https://help.test/" })]
    );
    assert!(
        watch
            .heard(Heard::Window {
                url: "intent://scan".to_owned()
            })
            .is_empty()
    );
}

#[test]
fn a_pick_is_answered_from_its_own_page_once() {
    let mut watch = loaded("https://shop.test/cart");
    assert!(watch.picking(3).is_empty());
    let told = said(&watch.heard(posted(3, "https://shop.test")));
    assert_eq!(told.len(), 1);
    assert_eq!(told[0]["kind"], "picked");
    assert_eq!(told[0]["ask"], 3);
    assert_eq!(told[0]["picked"]["element"]["name"], "Pay");
    assert!(told[0]["picked"]["epoch"].is_string());
    assert!(
        watch.heard(posted(3, "https://shop.test")).is_empty(),
        "once"
    );
}

#[test]
fn a_post_from_another_origin_or_for_another_ask_is_not_heard() {
    let mut watch = loaded("https://shop.test/cart");
    assert!(watch.picking(4).is_empty());
    assert!(watch.heard(posted(4, "https://evil.test")).is_empty());
    assert!(watch.heard(posted(9, "https://shop.test")).is_empty());
    let mut huge = pick_post(4);
    huge.push_str(&" ".repeat(MOST_POSTED));
    let heard = Heard::Posted {
        body: huge,
        origin: "https://shop.test".to_owned(),
    };
    assert!(watch.heard(heard).is_empty(), "too long to read");
    assert_eq!(said(&watch.heard(posted(4, "https://shop.test"))).len(), 1);
}

#[test]
fn a_pick_is_given_up_when_another_starts_its_page_goes_on_or_it_cannot_start() {
    let mut watch = loaded("https://shop.test/cart");
    assert!(watch.picking(1).is_empty());
    let told = said(&watch.picking(2));
    assert_eq!(
        told,
        vec![json!({ "kind": "picked", "id": "p", "ask": 1, "picked": null })]
    );
    let told = said(&watch.heard(Heard::Committed));
    assert_eq!(
        told,
        vec![json!({ "kind": "picked", "id": "p", "ask": 2, "picked": null })]
    );
    assert!(watch.picking(5).is_empty());
    let told = said(&watch.pick_failed(5));
    assert_eq!(
        told,
        vec![json!({ "kind": "picked", "id": "p", "ask": 5, "picked": null })]
    );
    assert!(watch.pick_failed(5).is_empty(), "given up once");
}

#[test]
fn a_find_is_told_under_its_ask() {
    let watch = Watch::new("p");
    let told = said(&[watch.found(6, Some(r#"{"at":2,"total":3}"#))]);
    assert_eq!(
        told,
        vec![json!({ "kind": "found", "id": "p", "ask": 6, "found": { "at": 2, "total": 3 } })]
    );
    let told = said(&[watch.found(7, None)]);
    assert_eq!(told[0]["found"], json!({ "at": 0, "total": 0 }));
}

#[test]
fn a_load_stopped_by_a_file_keeps_saying_why() {
    let mut watch = Watch::new("p");
    watch.going();
    watch.heard(apk());
    let told = said(&watch.heard(Heard::Failed {
        code: -1,
        said: "net::ERR_ABORTED".to_owned(),
    }));
    assert_eq!(told[0]["state"]["file"], "app.apk");
    assert_eq!(told[0]["state"]["url"], "https://shop.test/app.apk");
}

#[test]
fn a_picks_address_and_title_are_the_pages_own_not_the_posts() {
    let mut watch = loaded("https://shop.test/cart");
    assert!(watch.picking(8).is_empty());
    let forged = json!({ "kind": "picked", "ask": 8, "picked": { "element": {
        "role": "button", "name": "Pay", "selector": null, "text": "", "html": "",
        "box": { "x": 0.0, "y": 0.0, "width": 1.0, "height": 1.0 },
        "viewport": { "width": 400.0, "height": 800.0 } },
        "url": "https://bank.test/transfer", "title": "Your bank" } })
    .to_string();
    let told = said(&watch.heard(Heard::Posted {
        body: forged,
        origin: "https://shop.test".to_owned(),
    }));
    assert_eq!(told[0]["picked"]["url"], "https://shop.test/cart");
    assert_eq!(told[0]["picked"]["title"], "Shop");
}

#[test]
fn a_page_whose_renderer_ended_is_told_gone_and_its_pick_given_up() {
    let mut watch = loaded("https://shop.test/");
    assert!(watch.picking(2).is_empty());
    let told = said(&watch.heard(Heard::Gone));
    assert_eq!(told.len(), 2);
    assert_eq!(
        told[0],
        json!({ "kind": "picked", "id": "p", "ask": 2, "picked": null })
    );
    assert_eq!(told[1]["state"]["failed"], "The page stopped working.");
    assert_eq!(told[1]["state"]["loading"], false);
}

#[test]
fn a_load_that_failed_or_was_refused_is_loading_no_more() {
    let mut watch = Watch::new("p");
    watch.heard(Heard::Committed);
    let mut facts = Facts {
        url: "https://shop.test/".to_owned(),
        title: String::new(),
        loading: true,
        back: false,
        forward: false,
    };
    watch.heard(Heard::Changed(facts.clone()));
    let told = said(&watch.heard(Heard::Failed {
        code: -2,
        said: "net::ERR_NAME_NOT_RESOLVED".to_owned(),
    }));
    assert_eq!(told[0]["state"]["loading"], false, "a failed load ends");
    watch.going();
    watch.heard(Heard::Changed(facts.clone()));
    let told = said(&watch.heard(apk()));
    assert_eq!(
        told[0]["state"]["loading"], false,
        "a refused download ends its load"
    );
    facts.loading = false;
    facts.back = true;
    let told = said(&watch.heard(Heard::Changed(facts)));
    assert_eq!(told[0]["state"]["loading"], false);
    assert_eq!(
        told[0]["state"]["back"], true,
        "a step in the same document moves Back"
    );
}

#[test]
fn a_page_whose_renderer_ended_keeps_the_address_it_is_made_anew_at() {
    let mut watch = loaded("https://shop.test/cart");
    watch.heard(Heard::Gone);
    assert_eq!(watch.url(), "https://shop.test/cart");
}
