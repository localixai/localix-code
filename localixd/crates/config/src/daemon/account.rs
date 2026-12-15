//! `[account]` of `daemon.toml`: the OpenID Connect issuer the daemon signs the person in with
//! (`docs/account.md`). Absent, the Localix Account; another is `https://`, or `http://` to this
//! machine alone, as the issuer's own type checks. The client the daemon signs in as is always
//! `localixd`, so it is no key here.

use localixd_contracts::ext::account::Issuer;
use localixd_harness::text::present;
use serde::{Deserialize, Serialize};

/// `[account]`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Account {
    /// The issuer; absent, the Localix Account.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub issuer: Option<Issuer>,
}

impl Account {
    /// Whether it says nothing: then it is not written.
    #[must_use]
    pub const fn is_empty(&self) -> bool {
        self.issuer.is_none()
    }

    /// The issuer the daemon signs in with.
    #[must_use]
    pub fn issuer(&self) -> Issuer {
        self.issuer.clone().unwrap_or_default()
    }
}
