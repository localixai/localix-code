//! `account.json`, the one file of a sign-in: whom the daemon is signed in as, at which issuer,
//! and the refresh token that keeps it so. The shell writes it 0600 and atomically; the access
//! token and every attempt live in memory alone, so a restart keeps a finished sign-in and
//! forgets one still waiting. Its format is ours, held by vectors (`tests/vectors.rs`, V4).

use std::fmt;

use localixd_contracts::ext::account::LocalixAccount;
use serde::{Deserialize, Serialize};

use crate::secrets::Secret;

/// The format's version; another is refused, never guessed at.
pub const VERSION: u32 = 1;

/// What `account.json` holds.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Stored {
    /// [`VERSION`].
    pub version: u32,
    /// The issuer signed in with.
    pub issuer: String,
    /// The account's `sub` there.
    pub subject: String,
    /// Its email, when given.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
    /// Whether the issuer verified the email, when it said.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email_verified: Option<bool>,
    /// Its name, when given.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Its login (`preferred_username`), when given.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub login: Option<String>,
    /// Its picture as a `data:` URL, once fetched (`picture.rs`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub picture: Option<String>,
    /// The refresh token; absent once the issuer refused it, so the account needs a login.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refresh_token: Option<String>,
}

impl fmt::Debug for Stored {
    /// Everything but the refresh token (S7).
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Stored")
            .field("issuer", &self.issuer)
            .field("subject", &self.subject)
            .field("refresh_token", &self.refresh_token.as_ref().map(|_| ".."))
            .finish_non_exhaustive()
    }
}

impl Stored {
    /// The record of `account` with `refresh`.
    #[must_use]
    pub fn new(account: &LocalixAccount, refresh: Option<&Secret>) -> Self {
        Self {
            version: VERSION,
            issuer: account.issuer.clone(),
            subject: account.subject.clone(),
            email: account.email.clone(),
            email_verified: account.email_verified,
            name: account.name.clone(),
            login: account.login.clone(),
            picture: account.picture.clone(),
            refresh_token: refresh.map(|token| token.expose().to_owned()),
        }
    }

    /// The account it names.
    #[must_use]
    pub fn account(&self) -> LocalixAccount {
        LocalixAccount {
            issuer: self.issuer.clone(),
            subject: self.subject.clone(),
            email: self.email.clone(),
            email_verified: self.email_verified,
            name: self.name.clone(),
            login: self.login.clone(),
            picture: self.picture.clone(),
        }
    }

    /// The file's bytes: pretty JSON and a last newline, for a person who opens it.
    #[must_use]
    pub fn to_bytes(&self) -> Vec<u8> {
        let mut bytes = serde_json::to_vec_pretty(self).unwrap_or_default();
        bytes.push(b'\n');
        bytes
    }

    /// The record in `bytes`.
    ///
    /// # Errors
    /// Why it is not one: not JSON of this shape, or another version. The words name the place
    /// alone, never a value read there: the file holds a refresh token (S7).
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, String> {
        let stored: Self = serde_json::from_slice(bytes).map_err(|error| {
            let kind = match error.classify() {
                serde_json::error::Category::Io | serde_json::error::Category::Eof => "cut short",
                serde_json::error::Category::Syntax => "not JSON",
                serde_json::error::Category::Data => "not an account record",
            };
            format!("{kind} at line {}, column {}", error.line(), error.column())
        })?;
        if stored.version != VERSION {
            return Err(format!("version {} is not {VERSION}", stored.version));
        }
        Ok(stored)
    }
}
