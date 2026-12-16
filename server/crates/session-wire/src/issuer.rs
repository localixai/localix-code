//! The issuer's answers read (OpenID Connect Discovery 1.0, RFC 6749 5.1 and 5.2, OpenID Connect
//! Core 5.3): its discovery document, the token endpoint's tokens and refusals, UserInfo.

use serde::Deserialize;
use session_domain::Profile;

/// The endpoints the service uses, from discovery.
#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Discovery {
    /// `issuer`: must be the one configured.
    pub issuer: String,
    /// `authorization_endpoint`.
    pub authorization_endpoint: String,
    /// `token_endpoint`.
    pub token_endpoint: String,
    /// `userinfo_endpoint`.
    pub userinfo_endpoint: String,
    /// `revocation_endpoint`, if the issuer has one.
    pub revocation_endpoint: Option<String>,
    /// `jwks_uri`.
    pub jwks_uri: String,
}

/// A successful token answer.
#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct TokenAnswer {
    /// `access_token`.
    pub access_token: String,
    /// `expires_in`.
    #[serde(default)]
    pub expires_in: u64,
    /// `refresh_token`.
    pub refresh_token: Option<String>,
    /// `id_token`.
    pub id_token: Option<String>,
}

#[derive(Deserialize)]
struct TokenError {
    error: String,
}

#[derive(Deserialize)]
struct UserInfoAnswer {
    sub: String,
    name: Option<String>,
    email: Option<String>,
    #[serde(default)]
    email_verified: bool,
    preferred_username: Option<String>,
    picture: Option<String>,
}

/// The discovery document.
#[must_use]
pub fn read_discovery(body: &[u8]) -> Option<Discovery> {
    serde_json::from_slice(body).ok()
}

/// A token endpoint's `200`.
#[must_use]
pub fn read_tokens(body: &[u8]) -> Option<TokenAnswer> {
    serde_json::from_slice::<TokenAnswer>(body)
        .ok()
        .filter(|t| !t.access_token.is_empty())
}

/// A token endpoint's refusal code (`invalid_grant`, …).
#[must_use]
pub fn read_token_error(body: &[u8]) -> Option<String> {
    serde_json::from_slice::<TokenError>(body)
        .ok()
        .map(|e| e.error)
}

/// UserInfo's `sub` and profile.
#[must_use]
pub fn read_userinfo(body: &[u8]) -> Option<(String, Profile)> {
    let u: UserInfoAnswer = serde_json::from_slice(body).ok()?;
    let profile = Profile::from_userinfo(
        u.name,
        u.email,
        u.email_verified,
        u.preferred_username,
        u.picture,
    );
    Some((u.sub, profile))
}

#[cfg(test)]
#[path = "issuer_tests.rs"]
mod tests;
