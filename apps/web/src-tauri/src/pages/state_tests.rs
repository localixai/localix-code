//! A page's state from WebKit's facts, and why it did not come in a sentence for the person.

use super::{ANDROID_DOMAIN, Facts, Unloaded, failure_sentence, state_of};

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
fn a_device_the_phone_keeps_from_the_app_says_what_to_allow() {
    let why = error("WebViewClient", -1001, "net::ERR_FAILED");
    assert!(failure_sentence(&why).is_some_and(|said| said.contains("Nearby devices")));
}

#[test]
fn a_download_and_a_refused_address_say_why() {
    assert!(
        failure_sentence(&Unloaded::Download("app.apk".to_owned()))
            .is_some_and(|said| said.starts_with("app.apk is a file"))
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
fn a_page_whose_process_ended_stopped_working() {
    assert_eq!(
        failure_sentence(&Unloaded::Ended).as_deref(),
        Some("The page stopped working.")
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
            "url": "https://example.com/", "title": "", "loading": false,
            "back": true, "forward": false, "failed": "No server answered at this address.",
            "epoch": "e-2"
        }))
    );
}

#[test]
fn androids_web_view_errors_are_said_plainly() {
    let said = |code, words| failure_sentence(&error(ANDROID_DOMAIN, code, words));
    assert_eq!(
        said(-2, "net::ERR_NAME_NOT_RESOLVED").as_deref(),
        Some("No site was found at this address.")
    );
    assert_eq!(
        said(-2, "net::ERR_INTERNET_DISCONNECTED").as_deref(),
        Some("This phone is not connected to the internet.")
    );
    assert_eq!(
        said(-6, "net::ERR_CONNECTION_REFUSED").as_deref(),
        Some("No server answered at this address.")
    );
    assert_eq!(
        said(-8, "").as_deref(),
        Some("The site took too long to answer.")
    );
    assert_eq!(
        said(-11, "").as_deref(),
        Some("The site's secure connection could not be trusted.")
    );
    assert_eq!(
        said(-1, "net::ERR_SOMETHING_ODD").as_deref(),
        Some("The page could not be loaded."),
        "the view's own codes are no words for a person"
    );
}

#[test]
fn a_load_android_stopped_is_no_failure() {
    assert_eq!(
        failure_sentence(&error(ANDROID_DOMAIN, -1, "net::ERR_ABORTED")),
        None
    );
}
