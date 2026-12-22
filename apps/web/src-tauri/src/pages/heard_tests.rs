//! What Android's page view says (`PageView.kt`), read as the shell takes it, and the answers of a
//! script it ran.

#![allow(clippy::unwrap_used)]

use super::{Heard, heard_of, heard_on, origin_of, ran};
use crate::pages::state::Facts;

#[test]
fn each_kind_the_view_says_is_read() {
    assert_eq!(heard_of(r#"{"kind":"started"}"#), Some(Heard::Started));
    assert_eq!(heard_of(r#"{"kind":"committed"}"#), Some(Heard::Committed));
    assert_eq!(
        heard_of(r#"{"kind":"download","url":"https://a.test/a.zip","name":"a.zip"}"#),
        Some(Heard::Download {
            url: "https://a.test/a.zip".to_owned(),
            name: "a.zip".to_owned(),
        })
    );
    assert_eq!(heard_of(r#"{"kind":"gone"}"#), Some(Heard::Gone));
    assert_eq!(
        heard_of(concat!(
            r#"{"kind":"changed","url":"https://a.test/","title":"A","#,
            r#""loading":true,"back":false,"forward":true}"#
        )),
        Some(Heard::Changed(Facts {
            url: "https://a.test/".to_owned(),
            title: "A".to_owned(),
            loading: true,
            back: false,
            forward: true,
        }))
    );
    assert_eq!(
        heard_of(r#"{"kind":"failed","code":-2,"said":"net::ERR_NAME_NOT_RESOLVED"}"#),
        Some(Heard::Failed {
            code: -2,
            said: "net::ERR_NAME_NOT_RESOLVED".to_owned()
        })
    );
    assert_eq!(
        heard_of(r#"{"kind":"window","url":"https://b.test/"}"#),
        Some(Heard::Window {
            url: "https://b.test/".to_owned()
        })
    );
    assert_eq!(
        heard_of(r#"{"kind":"posted","body":"{}","origin":"https://a.test"}"#),
        Some(Heard::Posted {
            body: "{}".to_owned(),
            origin: "https://a.test".to_owned()
        })
    );
}

#[test]
fn each_word_names_its_page() {
    assert_eq!(
        heard_on(r#"{"id":"p-1","kind":"committed"}"#),
        Some(("p-1".to_owned(), Heard::Committed))
    );
    assert_eq!(heard_on(r#"{"kind":"committed"}"#), None);
}

#[test]
fn what_is_no_word_of_the_view_is_nothing() {
    assert_eq!(heard_of(r#"{"kind":"hands"}"#), None);
    assert_eq!(heard_of("not json"), None);
    assert_eq!(heard_of(r#"{"kind":"changed","url":1}"#), None);
}

#[test]
fn a_scripts_answer_is_its_text_or_nothing() {
    // The view answers a script's value as JSON: a string comes quoted.
    assert_eq!(
        ran(r#""{\"at\":1,\"total\":2}""#).as_deref(),
        Some(r#"{"at":1,"total":2}"#)
    );
    assert_eq!(ran(r#""picking""#).as_deref(), Some("picking"));
    assert_eq!(ran("null"), None);
    assert_eq!(ran("42"), None);
}

#[test]
fn an_origin_is_its_scheme_host_and_a_port_not_the_schemes_own() {
    let origin = |url: &str| origin_of(url);
    assert_eq!(
        origin("https://A.test/path?q#f").as_deref(),
        Some("https://a.test")
    );
    assert_eq!(origin("https://a.test").as_deref(), Some("https://a.test"));
    assert_eq!(
        origin("https://a.test:443/").as_deref(),
        Some("https://a.test")
    );
    assert_eq!(origin("http://a.test:80").as_deref(), Some("http://a.test"));
    assert_eq!(
        origin("http://a.test:8080/x").as_deref(),
        Some("http://a.test:8080")
    );
    assert_eq!(
        origin("https://user:pw@a.test/").as_deref(),
        Some("https://a.test")
    );
    assert_eq!(
        origin("http://[::1]:5310/").as_deref(),
        Some("http://[::1]:5310")
    );
    assert_eq!(origin("about:blank"), None);
    assert_eq!(origin("https://"), None);
    assert_eq!(origin("blob:https://a.test/uuid"), None);
}

#[test]
fn an_origin_is_read_as_a_browser_reads_its_address() {
    let origin = |url: &str| origin_of(url);
    // Upper case, a host in percent-escapes, a dotless number, a backslash and a host in Unicode
    // are each read as a browser reads them, so a post's origin and the page's compare alike.
    assert_eq!(
        origin("HTTPS://SHOP.TEST:443").as_deref(),
        Some("https://shop.test")
    );
    assert_eq!(
        origin("https://shop%2Etest/").as_deref(),
        Some("https://shop.test")
    );
    assert_eq!(
        origin("http://2130706433/").as_deref(),
        Some("http://127.0.0.1")
    );
    assert_eq!(
        origin("https://a.test\\@evil.test/").as_deref(),
        Some("https://a.test")
    );
    assert_eq!(
        origin("https://bücher.test/").as_deref(),
        Some("https://xn--bcher-kva.test")
    );
    assert_eq!(origin("https:///x").as_deref(), Some("https://x"));
}
