//! The person's settings that localixd keeps for every client of the machine
//! (`_ai.localix/prefs/*`), over the same connection as its terminals: the whole map read, one
//! key set, and the map localixd tells after any client's change, handed to one hearer. The
//! daemon stores keys and never reads a value: what a key means is the client's that owns it
//! (the app's own keys, `browser/settings_daemon.rs`).

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use serde_json::{Value, json};

use super::Client;
use super::client::ANSWER_MOST;
use super::wire::{self, NO_SUCH_METHOD, PrefsGetResult, PrefsSetParams, PrefsSetResult, Refused};

/// Every setting localixd keeps, by key, each value as a client gave it.
pub type Prefs = BTreeMap<String, Value>;

/// What hears the settings as localixd tells them after a change, and as they are read again
/// once a lost connection is made anew.
pub type PrefsHearer = Arc<dyn Fn(&Prefs) + Send + Sync>;

/// What hears the settings, held by the client: none until the app asks.
#[derive(Default)]
pub(super) struct PrefsHeld(Mutex<Option<PrefsHearer>>);

impl PrefsHeld {
    fn by(&self, hearer: PrefsHearer) {
        *crate::lock(&self.0) = Some(hearer);
    }

    /// Whether anything hears them.
    pub(super) fn wanted(&self) -> bool {
        crate::lock(&self.0).is_some()
    }

    /// `prefs` as localixd told them after a change, handed to what hears them.
    pub(super) fn told(&self, prefs: &Prefs) {
        // Cloned out: the hearer runs with no guard held.
        let hearer = crate::lock(&self.0).clone();
        if let Some(hearer) = hearer {
            hearer(prefs);
        }
    }

    /// Read again through `client` on a connection made anew, for what hears them.
    pub(super) fn again(&self, client: &Client) {
        if !self.wanted() {
            return;
        }
        match client.prefs() {
            Ok(prefs) => self.told(&prefs),
            // The last settings read stay what the app holds until one is reached again.
            Err(why) => log::warn!("localixd's settings were not read again: {why}"),
        }
    }
}

impl Client {
    /// Every setting localixd keeps, read now; from then on `hearer` is given them after each
    /// change of any client's (`prefs/changed`) and as they are read again on a connection made
    /// anew (the daemon restarted), so what the app holds is never older than the daemon's.
    pub fn hear_prefs(&self, hearer: PrefsHearer) -> Result<Prefs, String> {
        self.inner.prefs.by(hearer);
        self.prefs()
    }

    /// Every setting localixd keeps.
    pub fn prefs(&self) -> Result<Prefs, String> {
        let said = self.call(wire::PREFS_GET, &json!({}))?;
        let read: PrefsGetResult = serde_json::from_value(said)
            .map_err(|why| format!("localixd's settings do not read: {why}"))?;
        Ok(read.prefs.extra)
    }

    /// `key` given `value` in localixd (`null` takes it away): every setting after it, or why
    /// not, in the daemon's words.
    pub fn set_pref(&self, key: &str, value: Value) -> Result<Prefs, String> {
        let params = PrefsSetParams {
            key: key.to_owned(),
            value,
            meta: None,
            extra: BTreeMap::new(),
        };
        let said = self.refusable(wire::PREFS_SET, &params, ANSWER_MOST);
        let said = said.map_err(|refused| match refused {
            Refused {
                code: Some(NO_SUCH_METHOD),
                ..
            } => "this localixd keeps no settings: update localixd".to_owned(),
            Refused { message, .. } => message,
        })?;
        let read: PrefsSetResult = serde_json::from_value(said)
            .map_err(|why| format!("localixd's settings do not read: {why}"))?;
        Ok(read.prefs.extra)
    }
}

#[cfg(test)]
#[path = "prefs_tests.rs"]
mod tests;
