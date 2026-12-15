//! A page's state from WebKit's facts, and why it did not come in a sentence for the person.

use super::{Facts, Unloaded, failure_sentence, state_of};

fn error(domain: &str, code: i64, said: &str) -> Unloaded {
    Unloaded::Error {
        domain: domain.to_owned(),
        code,
        said: said.to_owned(),
    }
}

#[test]
fn the_url_systems_errors_are_said_plainly() {
    let said = |code| failure_sentence(&error("NSURLErrorDomain", code, "raw"));
    assert_eq!(
        said(-1003).as_deref(),
        Some("No site was found at this address.")
    );
    assert_eq!(
        said(-1004).as_deref(),
        Some("No server answered at this address.")
    );
    assert_eq!(
        said(-1009).as_deref(),
        Some("This Mac is not connected to the internet.")
    );
    assert_eq!(
        said(-1202).as_deref(),
        Some("The site's secure connection could not be trusted.")
    );
    assert_eq!(said(-1).as_deref(), Some("raw."));
}

#[test]
fn a_load_stopped_is_no_failure() {
    assert_eq!(
        failure_sentence(&error("NSURLErrorDomain", -999, "cancelled")),
        None
    );
    assert_eq!(
        failure_sentence(&error("WebKitErrorDomain", 102, "interrupted")),
        None
    );
}

#[test]
fn a_download_and_a_refused_address_say_why() {
    assert!(
        failure_sentence(&Unloaded::Download).is_some_and(|said| said.contains("download nothing"))
    );
    assert!(
        failure_sentence(&Unloaded::NotWeb).is_some_and(|said| said.contains("http and https"))
    );
    assert_eq!(
        failure_sentence(&error("Other", 1, "")).as_deref(),
        Some("The page could not be loaded.")
    );
}

#[test]
fn the_state_carries_the_facts_and_the_failure() {
    let facts = Facts {
        url: "https://example.com/".to_owned(),
        title: "Example".to_owned(),
        loading: false,
        back: true,
        forward: false,
    };
    let fine = state_of(&facts, None, None);
    assert_eq!(fine.failed, None);
    assert_eq!(fine.epoch, None, "before its first load commits");
    assert!(fine.back);
    let failed = state_of(
        &facts,
        Some(&error("NSURLErrorDomain", -1004, "")),
        Some("e-2"),
    );
    assert_eq!(
        failed.failed.as_deref(),
        Some("No server answered at this address.")
    );
    assert_eq!(
        serde_json::to_value(&failed).ok(),
        Some(serde_json::json!({
            "url": "https://example.com/", "title": "Example", "loading": false,
            "back": true, "forward": false, "failed": "No server answered at this address.",
            "epoch": "e-2"
        }))
    );
}
