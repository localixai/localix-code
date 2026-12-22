//! A page loads only web addresses, and a new window is a page tab asked of the ui.

use super::{allowed, openable};

#[test]
fn only_web_addresses_and_what_the_web_makes_load() {
    for url in [
        "http://localhost:3000/",
        "https://example.com/a?b#c",
        "HTTPS://EXAMPLE.COM",
        "about:blank",
        "about:srcdoc",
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
fn a_new_window_is_a_page_tab_only_for_a_web_address() {
    for url in ["https://example.com/help", "http://localhost:5310/"] {
        assert!(openable(url), "{url}");
    }
    for url in [
        "about:blank",
        "file:///etc",
        "blob:https://example.com/1",
        "",
    ] {
        assert!(!openable(url), "{url}");
    }
}
