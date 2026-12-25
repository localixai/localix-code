//! Tests of this app's device on its server: the token and id read back, the shell allowed.

use super::*;

const SAID: &str = "added d_7f3a with profile owner; its token, shown only now:\nlxd_abc123\nconnect: 127.0.0.1:7787 with \"Authorization: Bearer <token>\"\n";

#[test]
fn the_token_is_the_line_after_localixd_says_it_is_shown() {
    assert_eq!(token_of(SAID).as_deref(), Some("lxd_abc123"));
    assert_eq!(token_of("added d_1; its token, shown only now:\n\n"), None);
    assert_eq!(token_of("error: no such profile\n"), None);
}

#[test]
fn the_device_is_the_id_localixd_says_it_added() {
    assert_eq!(device_of(SAID).as_deref(), Some("d_7f3a"));
    assert_eq!(device_of("error: no such profile\n"), None);
}

#[test]
fn only_an_id_of_the_daemons_own_form_is_read() {
    for said in [
        "added D_7f3a with profile owner",
        "added _a with profile owner",
        "added a;rm with profile owner",
        "added 'a' with profile owner",
        "added  with profile owner",
    ] {
        assert_eq!(device_of(said), None, "{said}");
    }
    let long = format!("added a{} with profile owner", "b".repeat(64));
    assert_eq!(device_of(&long), None);
}

#[test]
fn the_shell_is_allowed_to_that_device_alone() {
    assert_eq!(
        allow_shell("d_7f3a").as_deref(),
        Some("localixd devices allow d_7f3a terminals.shell")
    );
    assert_eq!(allow_shell("a b"), None);
}
