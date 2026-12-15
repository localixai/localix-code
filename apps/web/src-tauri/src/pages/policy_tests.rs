//! A page loads only web addresses, and a new window is a page tab asked of the ui.

use super::{Navigation, allowed, navigation, openable};

#[test]
fn only_web_addresses_and_what_the_web_makes_load() {
    for url in [
        "http://localhost:3000/",
        "https://example.com/a?b#c",
        "HTTPS://EXAMPLE.COM",
        "about:blank",
        "blob:https://example.com/5f1c",
    ] {
        assert!(allowed(url), "{url}");
    }
    for url in [
        "file:///etc/passwd",
        "data:text/html,<p>hi",
        "javascript:alert(1)",
        "ai.localix.code://sign-in",
        "x-apple.systempreferences:com.apple",
        "mailto:a@example.com",
        "tauri://localhost",
        "ipc://localhost",
        "",
        "example.com",
        "1http://x",
    ] {
        assert!(!allowed(url), "{url}");
    }
}

#[test]
fn a_new_window_is_a_page_tab_of_its_own_and_only_for_a_web_address() {
    assert_eq!(
        navigation("https://example.com/help", true),
        Navigation::NewTab("https://example.com/help".to_owned())
    );
    assert_eq!(navigation("about:blank", true), Navigation::Refused);
    assert_eq!(navigation("file:///etc", true), Navigation::Refused);
    assert!(openable("http://localhost:5310/"));
    assert!(!openable("blob:https://example.com/1"));
}

#[test]
fn a_navigation_in_the_page_loads_there_when_it_may() {
    assert_eq!(navigation("https://example.com/", false), Navigation::Here);
    assert_eq!(navigation("about:srcdoc", false), Navigation::Here);
    assert_eq!(
        navigation("ai.localix.code://x", false),
        Navigation::Refused
    );
}
