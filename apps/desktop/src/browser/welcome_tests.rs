//! The app's welcome: due until the person has seen it, where the window can lay a page over all
//! it holds, and what its page says.

use super::*;

#[test]
fn it_is_due_until_seen_where_the_window_lays_a_page_over_the_rest() {
    let mut settings = Settings::default();
    assert_eq!(due(&settings), super::super::platform::OVER_PAGES);
    settings.page_flags.insert(SEEN.into(), true);
    assert!(!due(&settings));
    // A flag put back to false is a welcome not seen.
    settings.page_flags.insert(SEEN.into(), false);
    assert_eq!(due(&settings), super::super::platform::OVER_PAGES);
}

#[test]
fn its_page_says_it_is_done_or_asks_for_a_link() {
    assert_eq!(said("welcome done"), Some(Said::Done));
    assert_eq!(
        said(r#"k{"open":"https://code.localix.ai/vscode"}"#),
        Some(Said::Open("https://code.localix.ai/vscode".into()))
    );
    // Only a web link is opened; anything else the page says is nothing to the window.
    assert_eq!(said(r#"k{"open":"file:///etc/passwd"}"#), None);
    assert_eq!(
        said(r#"k{"llx":"flag","key":"welcome-seen","value":true}"#),
        None
    );
    assert_eq!(said("r 0 0"), None);
    assert_eq!(said("k{not json"), None);
}
