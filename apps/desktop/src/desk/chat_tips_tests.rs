//! Tests of what the app offers over its chats: a chat that starts is told the tips offered, an
//! offer reaches every chat open once, and it goes from them all when it is taken back.

use std::sync::Arc;

use serde_json::{Value, json};

use super::CHROME;
use crate::desk::tests::{caller, desk};
use crate::kind::testing::{ECHO, Echo};
use crate::testing::Scratch;

/// The kind of a chat: a document kind whose tab is a session's companion.
static CHAT: crate::kind::About = crate::kind::About {
    id: "chat",
    letter: 'c',
    document: true,
    ..ECHO
};

/// Each list of tips the chat's kind was told, oldest first.
fn told(echo: &Echo) -> Vec<Value> {
    (echo.heard().iter())
        .filter_map(|heard| heard.strip_prefix("told tips "))
        .map(|told| serde_json::from_str(told).unwrap())
        .collect()
}

#[test]
fn every_chat_is_told_what_the_app_offers_until_it_is_taken_back() {
    let echo = Arc::new(Echo {
        about: Some(&CHAT),
        companion: true,
        ..Echo::default()
    });
    crate::kind::install(vec![Arc::clone(&echo) as Arc<dyn crate::kind::Kind>]);
    let scratch = Scratch::new();
    let desk = desk();
    let me = caller(&desk, scratch.path(), None);
    desk.made(&me.call(), &CHAT, &json!({})).unwrap();

    // A chat that starts hears that nothing is offered.
    desk.chat_ready("c1");
    assert_eq!(told(&echo), [json!([])]);

    // An agent's page found no Chrome: offered, once however often it is found missing.
    desk.offer_tip(CHROME);
    desk.offer_tip(CHROME);
    let chrome = json!([{
        "id": "chrome",
        "text": "Agents use Chrome for web pages.",
        "label": "Install Localix Code for Chrome",
        "url": crate::browser::CHROME_PAGE,
    }]);
    assert_eq!(told(&echo), [json!([]), chrome.clone()]);

    // Chrome reached: the offer goes from every chat.
    desk.withdraw_tip(CHROME.id);
    desk.withdraw_tip(CHROME.id);
    assert_eq!(told(&echo), [json!([]), chrome, json!([])]);
}
