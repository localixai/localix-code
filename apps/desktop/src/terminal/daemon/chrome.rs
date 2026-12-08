//! The person's Chrome, reached through localixd over the same connection as its terminals: one
//! MCP request carried to Localix Code for Chrome (`_ai.localix/browser/call`), its result given
//! back as it came. The extension, not the app, holds the tabs; the app only forwards.
//!
//! What stops a call short is told apart, since each asks the person something else: no
//! extension connected (Chrome closed, or the extension not installed), a localixd too old to
//! have the method, or the daemon's own failure in its words.

use std::time::Duration;

use serde_json::{Value, json};

use super::Client;
use super::wire::{NO_SUCH_METHOD, Refused};

/// The daemon's method that carries one MCP request to the connected extension.
pub(super) const BROWSER_CALL: &str = "_ai.localix/browser/call";
/// The reason the daemon names when no extension is connected.
const NO_BROWSER: &str = "no_browser";
/// How long a call waits: a page's steps may take a minute, and a load of its own.
const CHROME_MOST: Duration = Duration::from_secs(75);

/// Why Chrome was not reached.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Unreached {
    /// No Localix Code for Chrome is connected to localixd.
    NoBrowser,
    /// The localixd that answers has no way to Chrome yet.
    OldDaemon,
    /// localixd could not be reached, or refused the call: its words.
    Failed(String),
}

impl From<Refused> for Unreached {
    fn from(refused: Refused) -> Self {
        match (refused.code, refused.reason.as_deref()) {
            (_, Some(NO_BROWSER)) => Self::NoBrowser,
            (Some(NO_SUCH_METHOD), _) => Self::OldDaemon,
            _ => Self::Failed(refused.message),
        }
    }
}

impl Client {
    /// The MCP request `method` with `params`, made of the extension in the person's Chrome:
    /// its result as the extension gave it.
    pub fn browser_call(&self, method: &str, params: &Value) -> Result<Value, Unreached> {
        let carried = json!({ "method": method, "params": params });
        (self.refusable(BROWSER_CALL, &carried, CHROME_MOST)).map_err(Unreached::from)
    }
}

#[cfg(test)]
#[path = "chrome_tests.rs"]
mod tests;
