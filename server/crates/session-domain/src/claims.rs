//! The issuer's tokens judged by their claims, once their signature checked out elsewhere
//! (docs/SESSION.md): an ID token must name the issuer, this client, the flow's nonce, a `sub` and
//! a `sid`, and not be expired; a logout token (Back-Channel Logout 1.0 2.6) must name the issuer
//! and this client, be issued within two minutes, carry the back-channel event and no nonce, a
//! `jti`, and a `sid` or a `sub`.

use crate::{Account, Seconds, Sid, Sub, Timestamp};
use alloc::string::String;
use alloc::vec::Vec;

/// How far a logout token's `iat` may be from now.
pub(crate) const LOGOUT_WINDOW: Seconds = Seconds::new(120);

/// An ID token's claims as read.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct IdClaims {
    /// `iss`.
    pub iss: Option<String>,
    /// `aud`, a string or each of an array.
    pub aud: Vec<String>,
    /// `azp`, authorized party (OpenID Connect Core 1.0 3.1.3.7).
    pub azp: Option<String>,
    /// `sub`.
    pub sub: Option<String>,
    /// `sid`.
    pub sid: Option<String>,
    /// `nonce`.
    pub nonce: Option<String>,
    /// `exp`.
    pub exp: Option<u64>,
}

/// Why an ID token is not taken.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum IdRefusal {
    /// Another issuer, another audience, or another nonce than the flow's.
    NotOurs,
    /// Expired, or no `exp`.
    Expired,
    /// No `sub` or no `sid`.
    Incomplete,
}

impl IdClaims {
    /// The account and issuer's session of a token for `client` of `issuer` with `nonce`, at `now`.
    ///
    /// # Errors
    /// The first claim that does not hold.
    pub fn check(
        &self,
        issuer: &str,
        client: &str,
        nonce: &str,
        now: Timestamp,
    ) -> Result<(Account, Sid), IdRefusal> {
        let azp_ok = match self.azp.as_deref() {
            Some(azp) => azp == client,
            None => self.aud.len() <= 1,
        };
        let ours = self.iss.as_deref() == Some(issuer)
            && self.aud.iter().any(|a| a == client)
            && azp_ok
            && self.nonce.as_deref() == Some(nonce);
        if !ours {
            return Err(IdRefusal::NotOurs);
        }
        if self
            .exp
            .is_none_or(|exp| Timestamp::from_secs(exp).has_passed(now))
        {
            return Err(IdRefusal::Expired);
        }
        let sub = self
            .sub
            .as_deref()
            .filter(|s| !s.is_empty())
            .ok_or(IdRefusal::Incomplete)?;
        let sid = self
            .sid
            .as_deref()
            .filter(|s| !s.is_empty())
            .ok_or(IdRefusal::Incomplete)?;
        let account = Account {
            issuer: String::from(issuer),
            sub: Sub::new(sub),
        };
        Ok((account, Sid::new(sid)))
    }
}

/// A logout token's claims as read.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LogoutClaims {
    /// `iss`.
    pub iss: Option<String>,
    /// `aud`, a string or each of an array.
    pub aud: Vec<String>,
    /// `iat`.
    pub iat: Option<u64>,
    /// Whether `events` names the back-channel logout event.
    pub event: bool,
    /// Whether it carries a `nonce`.
    pub nonce: bool,
    /// `jti`.
    pub jti: Option<String>,
    /// `sid`.
    pub sid: Option<String>,
    /// `sub`.
    pub sub: Option<String>,
}

/// What a logout token ends.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum LogoutTarget {
    /// Every session of that issuer's session.
    Session(Sid),
    /// Every session of that account.
    Account(Sub),
}

/// Why a logout token is not taken.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LogoutRefusal {
    /// Another issuer or another audience.
    NotOurs,
    /// Issued more than two minutes from now, or no `iat`.
    Stale,
    /// No back-channel event, a nonce, no `jti`, or neither `sid` nor `sub`.
    Malformed,
}

impl LogoutClaims {
    /// What a token for `client` of `issuer` ends at `now`, with its `jti`.
    ///
    /// # Errors
    /// The first claim that does not hold.
    pub fn check(
        &self,
        issuer: &str,
        client: &str,
        now: Timestamp,
    ) -> Result<(LogoutTarget, String), LogoutRefusal> {
        if self.iss.as_deref() != Some(issuer) || !self.aud.iter().any(|a| a == client) {
            return Err(LogoutRefusal::NotOurs);
        }
        let near = |iat: u64| {
            let at = Timestamp::from_secs(iat);
            at.until(now) <= LOGOUT_WINDOW && now.until(at) <= LOGOUT_WINDOW
        };
        if !self.iat.is_some_and(near) {
            return Err(LogoutRefusal::Stale);
        }
        let jti = self.jti.clone().filter(|j| !j.is_empty());
        let (Some(jti), true, false) = (jti, self.event, self.nonce) else {
            return Err(LogoutRefusal::Malformed);
        };
        let some = |v: &Option<String>| v.clone().filter(|s| !s.is_empty());
        match (some(&self.sid), some(&self.sub)) {
            (Some(sid), _) => Ok((LogoutTarget::Session(Sid::new(sid)), jti)),
            (None, Some(sub)) => Ok((LogoutTarget::Account(Sub::new(sub)), jti)),
            (None, None) => Err(LogoutRefusal::Malformed),
        }
    }
}

#[cfg(test)]
#[path = "claims_tests.rs"]
mod tests;
