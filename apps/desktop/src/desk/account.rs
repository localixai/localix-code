//! The Localix Account that localixd signs this machine in to, over the one connection the app
//! keeps to localixd (`term/daemon.rs`): where the sign-in stands read on a thread of its own as
//! the app opens, heard after every change and read again as the connection is made anew, each
//! told to the window (the side's row, `browser/account_row.rs`); and what the person picked on
//! the row asked of localixd, which tells how it went the same way.

use std::sync::Arc;

use super::Desk;
use crate::browser::{AccountAsk, AccountTold};
use crate::terminal::daemon::{AccountHearer, AccountNow, Client};

impl Desk {
    /// Where the sign-in stands, read as the app opens and heard from then on. With no localixd
    /// here the row stays away.
    pub fn hear_account(&self) {
        if cfg!(feature = "test-server") {
            return;
        }
        let browser = self.browser.clone();
        let read = std::thread::Builder::new()
            .name("localixd-account".into())
            .spawn(move || {
                let path = crate::browser::login_path();
                let here = crate::update::localixd().look(path.as_deref()).is_some();
                let Some(client) = super::term::daemon_client().filter(|_| here) else {
                    return;
                };
                let told = browser.clone();
                let hearer: AccountHearer = Arc::new(move |now: &AccountNow| {
                    if let Some(browser) = &told {
                        browser.account_said(&told_of(now));
                    }
                });
                match client.hear_account(hearer) {
                    Ok(now) => {
                        if let Some(browser) = &browser {
                            browser.account_said(&told_of(&now));
                        }
                    }
                    Err(why) => log::warn!("localixd's account was not read: {why}"),
                }
            });
        if let Err(why) = read {
            log::warn!("localixd's account was not read (no thread: {why})");
        }
    }
}

/// The person picked `ask` on the account's row: asked of localixd on a thread of its own,
/// since a sign-in waits on the issuer. What changes, localixd tells (`auth/changed`).
pub(super) fn account_asked(ask: AccountAsk) {
    let asked = std::thread::Builder::new()
        .name("localixd-account-ask".into())
        .spawn(move || match super::term::daemon_client() {
            Some(client) => asked(client, &ask),
            None => log::warn!("the account: no localixd here"),
        });
    if let Err(why) = asked {
        log::warn!("the account's action was not sent to localixd: {why}");
    }
}

/// Where the sign-in stands, as the window takes it.
fn told_of(now: &AccountNow) -> AccountTold {
    let account = now.account.as_ref();
    AccountTold {
        state: now.state.clone(),
        name: account.and_then(|account| account.name.clone()),
        login: account.and_then(|account| account.login.clone()),
        email: account.and_then(|account| account.email.clone()),
        picture: account.and_then(|account| account.picture.clone()),
        issuer: account.map(|account| account.issuer.clone()),
        attempt: (now.attempt.as_ref())
            .map(|attempt| (attempt.attempt_id.clone(), attempt.url.clone())),
    }
}

/// `ask` of localixd through `client`; a sign-in's page opened in the person's browser.
fn asked(client: &Client, ask: &AccountAsk) {
    let done = match ask {
        AccountAsk::SignIn => client
            .sign_in()
            .map(|url| crate::browser::account_page_opened(&url)),
        AccountAsk::Cancel(attempt) => client.cancel_sign_in(attempt),
        AccountAsk::SignOut => client.sign_out(),
    };
    if let Err(why) = done {
        log::warn!("the account: localixd refused {ask:?}: {why}");
    }
}
