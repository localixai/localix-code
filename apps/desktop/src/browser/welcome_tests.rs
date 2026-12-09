//! The app's welcome: due until localixd says the person has seen it, where the window can lay a page over all
//! it holds, and what its page says.

use super::*;

#[test]
fn it_is_due_until_localixd_says_it_was_seen_and_never_on_a_guess() {
    use super::super::settings::daemon::{Kept, Prefs, WELCOME_KEY};
    let told = |prefs: &[(&str, Value)]| {
        let prefs: Prefs = prefs
            .iter()
            .map(|(key, value)| ((*key).into(), value.clone()))
            .collect();
        Some(Kept::of(&prefs))
    };
    let over = super::super::platform::OVER_PAGES;
    assert_eq!(due(told(&[])), over);
    assert!(!due(told(&[(WELCOME_KEY, serde_json::json!(true))])));
    // Another product's welcome seen is not this one's.
    assert_eq!(
        due(told(&[(
            "page.welcome-seen.vscode",
            serde_json::json!(true)
        )])),
        over
    );
    // localixd not answered, or not reached: nothing is shown on a guess.
    assert!(!due(None));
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
