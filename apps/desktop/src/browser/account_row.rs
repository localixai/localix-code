//! The Localix Account's row at the foot of the side: who this machine is signed in as (their
//! picture, else their initial, and their name), or Sign In. What it shows is worded here from
//! where localixd says the sign-in stands, held for every window and told to each side as
//! `AC(row)`; what the person picks on it is read back here (`account …`), the work with
//! localixd left to the app (`Heard::Account`), the pages it opens opened here.

use std::sync::Mutex;

use serde::Serialize;

/// Where localixd says the sign-in stands, as the app tells the window (`desk/account.rs`).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AccountTold {
    /// `signedIn`, `signingIn`, `signedOut` or `needsLogin`.
    pub state: String,
    pub name: Option<String>,
    pub login: Option<String>,
    pub email: Option<String>,
    /// The picture localixd keeps, as a `data:` URL.
    pub picture: Option<String>,
    /// The issuer the account is of: where it is managed.
    pub issuer: Option<String>,
    /// The sign-in that waits: its attempt's id and the address the person opens.
    pub attempt: Option<(String, String)>,
}

/// The row as the side draws it. None while localixd has not said: no row at all.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub(crate) struct Row {
    /// `signedIn`, `signingIn`, `signedOut` or `needsLogin`.
    state: String,
    /// The person's name, else their login, else their email.
    name: Option<String>,
    /// The line under the name in the menu: the email, else the login.
    detail: Option<String>,
    /// The picture as a `data:` URL localixd keeps, never an address on the web.
    picture: Option<String>,
    /// The first letter of the name, drawn where there is no picture.
    initial: Option<String>,
}

/// What the row holds besides what it shows: where the account is managed, the address a sign-in
/// waits at and the attempt's id.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct Held {
    row: Option<Row>,
    issuer: Option<String>,
    attempt: Option<(String, String)>,
}

static HELD: Mutex<Held> = Mutex::new(Held {
    row: None,
    issuer: None,
    attempt: None,
});

/// What the person picked on the row.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AccountAsk {
    /// Sign in, in their browser.
    SignIn,
    /// The sign-in that waits, cancelled (its attempt's id).
    Cancel(String),
    /// Sign this machine out.
    SignOut,
}

/// Where the sign-in stands, as localixd told it: held, and whether the row changed.
pub(crate) fn told(now: &AccountTold) -> bool {
    let held = held_of(now);
    let mut was = crate::lock(&HELD);
    let changed = was.row != held.row;
    *was = held;
    changed
}

/// What the row holds for where the sign-in stands.
fn held_of(now: &AccountTold) -> Held {
    let name = [&now.name, &now.login, &now.email]
        .into_iter()
        .find_map(|said| said.clone().filter(|said| !said.trim().is_empty()));
    let detail = now.email.clone().or_else(|| now.login.clone());
    let row = Row {
        state: now.state.clone(),
        initial: name
            .as_deref()
            .and_then(|name| name.trim().chars().next())
            .map(|first| first.to_uppercase().collect()),
        detail: detail.filter(|detail| Some(detail) != name.as_ref()),
        name,
        picture: (now.picture.clone()).filter(|picture| picture.starts_with("data:image/")),
    };
    Held {
        row: Some(row),
        issuer: now.issuer.clone(),
        attempt: now.attempt.clone(),
    }
}

/// The script that draws the row as held: `AC(null)` before localixd has said.
pub(super) fn script() -> String {
    let row = crate::lock(&HELD).row.clone();
    format!("AC({})", crate::page::json(&serde_json::json!(row)))
}

/// What a press on the row comes to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Picked {
    /// An ask for the app, which asks localixd.
    Ask(AccountAsk),
    /// Done by the row itself (a page opened), or nothing it can do now.
    Done,
}

/// What the side said on the row, when its words are the row's.
pub(super) fn said(said: &str) -> Option<Picked> {
    let what = said.strip_prefix("account ")?;
    let held = crate::lock(&HELD).clone();
    let ask = match what {
        "signin" => Some(AccountAsk::SignIn),
        "signout" => Some(AccountAsk::SignOut),
        "cancel" => held.attempt.map(|(attempt, _)| AccountAsk::Cancel(attempt)),
        "reopen" => {
            if let Some((_, url)) = held.attempt {
                opened(&url);
            }
            None
        }
        "manage" => {
            if let Some(issuer) = held.issuer {
                opened(&issuer);
            }
            None
        }
        _ => None,
    };
    Some(ask.map_or(Picked::Done, Picked::Ask))
}

/// `address` opened in the person's browser, when it is a web page.
pub(crate) fn opened(address: &str) {
    let web = address.starts_with("https://") || address.starts_with("http://127.0.0.1");
    if web && !super::platform::open_web(address) {
        log::warn!("the account's page was not opened");
    }
}

#[cfg(test)]
#[path = "account_row_tests.rs"]
mod tests;
