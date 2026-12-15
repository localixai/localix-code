//! The fake issuer's UserInfo endpoint (OpenID Connect Core 1.0 section 5.3), where the real
//! server gives the person's email and name: its ID token names only `sub`. A test turns it to
//! another account's profile or down, to see the daemon refuse or keep the sign-in. Its tokens are
//! bound to the daemon's key: one is taken only as `Authorization: DPoP` with a proof by that key
//! whose `ath` is the token's hash.

use serde_json::json;

use super::{EMAIL, Issuer, NAME, Presented};

/// What the UserInfo endpoint answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Profile {
    /// The account's profile, for a live access token.
    Given,
    /// A profile of another account than the ID token's (`sub`).
    Other,
    /// A 503: the endpoint is down while the rest of the issuer answers.
    Down,
}

impl Issuer {
    /// The UserInfo endpoint (OpenID Connect Core 1.0 section 5.3): the profile for an access
    /// token it gave, presented as `DPoP` with a proof by its key, else 401 as RFC 9449 section 7
    /// answers.
    pub(super) fn userinfo(&mut self, presented: Presented<'_>, unix_s: u64) -> (u16, String) {
        let refused = (401, json!({ "error": "invalid_token" }).to_string());
        let token = presented
            .authorization
            .and_then(|said| said.strip_prefix("DPoP "));
        let Some(token) = token else {
            return refused;
        };
        let held = (self.access.iter())
            .find(|(live, ..)| live == token)
            .cloned();
        let Some((_, own, bound)) = held else {
            return refused;
        };
        let proof = (presented.dpop, presented.again);
        let proven = self.proven(proof, ("GET", "/userinfo"), Some(token), unix_s);
        if !proven.is_some_and(|jkt| self.same_key(&jkt, &bound)) {
            return refused;
        }
        let subject = match self.profile {
            Profile::Given => own,
            Profile::Other => format!("{own}-other"),
            Profile::Down => return (503, String::new()),
        };
        let mut profile = json!({ "sub": subject, "email": EMAIL, "email_verified": true, "name": self.name.as_deref().unwrap_or(NAME) });
        if let (Some(login), Some(said)) = (&self.person.0, profile.as_object_mut()) {
            said.insert("preferred_username".to_owned(), json!(login));
        }
        if let (Some(picture), Some(said)) = (&self.person.1, profile.as_object_mut()) {
            said.insert("picture".to_owned(), json!(picture));
        }
        (200, profile.to_string())
    }
}
