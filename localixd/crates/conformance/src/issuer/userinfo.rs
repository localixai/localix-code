//! The fake issuer's UserInfo endpoint (OpenID Connect Core 1.0 section 5.3), where the real
//! server gives the person's email and name: its ID token names only `sub`. A test turns it to
//! another account's profile or down, to see the daemon refuse or keep the sign-in.

use serde_json::json;

use super::{EMAIL, Issuer, NAME};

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
    /// token it gave, else 401 as RFC 6750 section 3.1 answers.
    pub(super) fn userinfo(&self, bearer: Option<&str>) -> (u16, String) {
        let held = bearer.and_then(|token| self.access.iter().find(|(live, _)| live == token));
        let Some((_, own)) = held else {
            return (401, json!({ "error": "invalid_token" }).to_string());
        };
        let subject = match self.profile {
            Profile::Given => own.clone(),
            Profile::Other => format!("{own}-other"),
            Profile::Down => return (503, String::new()),
        };
        let mut profile =
            json!({ "sub": subject, "email": EMAIL, "email_verified": true, "name": NAME });
        if let (Some(login), Some(said)) = (&self.person.0, profile.as_object_mut()) {
            said.insert("preferred_username".to_owned(), json!(login));
        }
        if let (Some(picture), Some(said)) = (&self.person.1, profile.as_object_mut()) {
            said.insert("picture".to_owned(), json!(picture));
        }
        (200, profile.to_string())
    }
}
