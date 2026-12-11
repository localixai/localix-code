//! The account's row worded from where localixd says the sign-in stands, and what the side
//! says on it read back.

use super::*;

fn signed_in(name: Option<&str>, login: Option<&str>, email: Option<&str>) -> AccountTold {
    AccountTold {
        state: "signedIn".to_owned(),
        name: name.map(str::to_owned),
        login: login.map(str::to_owned),
        email: email.map(str::to_owned),
        issuer: Some("https://platform.localix.ai".to_owned()),
        ..AccountTold::default()
    }
}

fn row(told: &AccountTold) -> Row {
    held_of(told).row.unwrap()
}

#[test]
fn signed_in_shows_the_name_its_initial_and_the_picture_kept() {
    let told = AccountTold {
        picture: Some("data:image/png;base64,iVBORw0KGgo=".to_owned()),
        ..signed_in(Some("rustam"), Some("rsaryev"), Some("person@example.com"))
    };
    let shown = row(&told);
    assert_eq!(shown.name.as_deref(), Some("rustam"));
    assert_eq!(shown.initial.as_deref(), Some("R"));
    assert_eq!(shown.detail.as_deref(), Some("person@example.com"));
    assert_eq!(
        shown.picture.as_deref(),
        Some("data:image/png;base64,iVBORw0KGgo=")
    );
}

#[test]
fn a_nameless_account_is_named_by_its_login_then_its_email() {
    let by_login = row(&signed_in(
        Some(" "),
        Some("rsaryev"),
        Some("p@example.com"),
    ));
    assert_eq!(by_login.name.as_deref(), Some("rsaryev"));
    assert_eq!(by_login.detail.as_deref(), Some("p@example.com"));
    let by_email = row(&signed_in(None, None, Some("p@example.com")));
    assert_eq!(by_email.name.as_deref(), Some("p@example.com"));
    assert_eq!(by_email.detail, None, "the name is not said twice");
}

#[test]
fn only_a_kept_picture_is_drawn_never_an_address() {
    let told = AccountTold {
        picture: Some("https://example.com/a.png".to_owned()),
        ..signed_in(Some("a"), None, None)
    };
    assert_eq!(row(&told).picture, None);
}

#[test]
fn signed_out_and_a_waiting_sign_in_hold_what_their_menu_needs() {
    let out = AccountTold {
        state: "signedOut".to_owned(),
        ..AccountTold::default()
    };
    assert_eq!(row(&out).name, None);
    let waiting = (
        "a1".to_owned(),
        "https://platform.localix.ai/device".to_owned(),
    );
    let held = held_of(&AccountTold {
        state: "signingIn".to_owned(),
        attempt: Some(waiting.clone()),
        ..AccountTold::default()
    });
    assert_eq!(held.row.unwrap().state, "signingIn");
    assert_eq!(held.attempt, Some(waiting));
}

#[test]
fn the_rows_words_are_read_back_and_no_others() {
    assert_eq!(
        said("account signin"),
        Some(Picked::Ask(AccountAsk::SignIn))
    );
    assert_eq!(
        said("account signout"),
        Some(Picked::Ask(AccountAsk::SignOut))
    );
    assert_eq!(said("account whatever"), Some(Picked::Done));
    assert_eq!(said("side git"), None);
}
