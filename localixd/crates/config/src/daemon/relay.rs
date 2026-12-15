//! `[relay]` of `daemon.toml`: the relay the daemon links to while the person is signed in
//! (`docs/link.md`), and whether it does. Absent, the Localix relay, on; another is `https://`,
//! or `http://` to this machine alone, as the relay's own type checks. Read when `serve` starts.

use localixd_contracts::relay::RelayUrl;
use localixd_harness::text::present;
use serde::{Deserialize, Serialize};

/// `[relay]`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Relay {
    /// The relay; absent, the Localix relay.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub url: Option<RelayUrl>,
    /// Whether the daemon links to it while signed in; absent, it does.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub enabled: Option<bool>,
}

impl Relay {
    /// Whether it says nothing: then it is not written.
    #[must_use]
    pub const fn is_empty(&self) -> bool {
        self.url.is_none() && self.enabled.is_none()
    }

    /// The relay the daemon links to, when it does: `None` with `enabled = false`.
    #[must_use]
    pub fn relay(&self) -> Option<RelayUrl> {
        self.enabled
            .unwrap_or(true)
            .then(|| self.url.clone().unwrap_or_default())
    }
}
