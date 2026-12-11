//! The Localix Account that localixd signs this machine in to (`_ai.localix/auth/*`), over the
//! same connection as its terminals: where the sign-in stands read, every change localixd tells
//! after it (`auth/changed`, any client's sign-in or sign-out) handed to one hearer and read
//! again on a connection made anew, a sign-in begun in the person's browser, one cancelled, and
//! a sign-out. The waiting for the person is localixd's: the app only shows what it is told.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use serde_json::json;

use super::Client;
use super::client::ANSWER_MOST;
use super::wire::{
    self, AuthBeginParams, AuthBeginParamsTypeHow, AuthBeginResult, AuthCancelParams,
    AuthChangedNotification, NO_SUCH_METHOD, Refused,
};

/// Where the sign-in stands, whole, as `auth/status` answers and `auth/changed` tells it.
pub type AccountNow = AuthChangedNotification;

/// What hears where the sign-in stands after each change, and as it is read again once a lost
/// connection is made anew.
pub type AccountHearer = Arc<dyn Fn(&AccountNow) + Send + Sync>;

/// What hears where the sign-in stands, held by the client: none until the app asks.
#[derive(Default)]
pub(super) struct AccountHeld(Mutex<Option<AccountHearer>>);

impl AccountHeld {
    /// Whether anything hears it.
    pub(super) fn wanted(&self) -> bool {
        crate::lock(&self.0).is_some()
    }

    /// Where the sign-in stands as localixd told it, handed to what hears it.
    pub(super) fn told(&self, now: &AccountNow) {
        let hearer = crate::lock(&self.0).clone();
        if let Some(hearer) = hearer {
            hearer(now);
        }
    }

    /// Read again through `client` on a connection made anew, for what hears it.
    pub(super) fn again(&self, client: &Client) {
        if !self.wanted() {
            return;
        }
        match client.account() {
            Ok(now) => self.told(&now),
            Err(why) => log::warn!("localixd's account was not read again: {why}"),
        }
    }
}

impl Client {
    /// Where the sign-in stands, read now; from then on `hearer` is given it after each change
    /// localixd tells and as it is read again on a connection made anew.
    pub fn hear_account(&self, hearer: AccountHearer) -> Result<AccountNow, String> {
        *crate::lock(&self.inner.account.0) = Some(hearer);
        self.account()
    }

    /// Where the sign-in stands.
    pub fn account(&self) -> Result<AccountNow, String> {
        let said = self.refusable(wire::AUTH_STATUS, &json!({}), ANSWER_MOST);
        let said = said.map_err(refused)?;
        serde_json::from_value(said)
            .map_err(|why| format!("localixd's account does not read: {why}"))
    }

    /// A sign-in begun in the person's browser: the address they open. localixd tells how it
    /// goes (`auth/changed`).
    pub fn sign_in(&self) -> Result<String, String> {
        let params = AuthBeginParams {
            how: AuthBeginParamsTypeHow::Browser,
            meta: None,
            extra: BTreeMap::new(),
        };
        let said = self.refusable(wire::AUTH_BEGIN, &params, ANSWER_MOST);
        let begun: AuthBeginResult = serde_json::from_value(said.map_err(refused)?)
            .map_err(|why| format!("localixd's sign-in does not read: {why}"))?;
        Ok(begun.url)
    }

    /// The sign-in `attempt` cancelled.
    pub fn cancel_sign_in(&self, attempt: &str) -> Result<(), String> {
        let params = AuthCancelParams {
            attempt_id: attempt.to_owned(),
            meta: None,
            extra: BTreeMap::new(),
        };
        let said = self.refusable(wire::AUTH_CANCEL, &params, ANSWER_MOST);
        said.map(drop).map_err(refused)
    }

    /// This machine signed out of the account.
    pub fn sign_out(&self) -> Result<(), String> {
        let said = self.refusable(wire::AUTH_SIGN_OUT, &json!({}), ANSWER_MOST);
        said.map(drop).map_err(refused)
    }
}

/// localixd's refusal in its words; one that keeps no account, said so.
fn refused(refused: Refused) -> String {
    match refused {
        Refused {
            code: Some(NO_SUCH_METHOD),
            ..
        } => "this localixd keeps no account: update localixd".to_owned(),
        Refused { message, .. } => message,
    }
}
