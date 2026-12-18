//! The issuer's answers, read (api-parse-dont-validate): its discovery document (OpenID Connect
//! Discovery 1.0 section 3, RFC 8414), a token answer or error (RFC 6749 sections 5.1 and 5.2),
//! and a device authorization (RFC 8628 section 3.2); the UserInfo answer is `profile.rs`'s. Each is outside input: read whole or
//! refused, never trusted past what is checked. Every endpoint the daemon will fetch or hand a
//! client is held to the issuer's origin, so a discovery document cannot send a code or a
//! person anywhere else.

use localixd_contracts::ext::account::Issuer;
use serde::Deserialize;

use crate::io::Response;
use crate::secrets::Secret;

/// The issuer's endpoints the daemon uses.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Discovery {
    /// Where the browser goes (RFC 6749 section 3.1).
    pub authorization: String,
    /// Where codes, device codes and refresh tokens are exchanged (section 3.2).
    pub token: String,
    /// Where a device authorization starts (RFC 8628), when the issuer offers one.
    pub device: Option<String>,
    /// Where a refresh token is revoked (RFC 7009), when the issuer offers one.
    pub revocation: Option<String>,
    /// The keys ID tokens are signed with.
    pub jwks: String,
    /// Where the account's profile is read with the access token (OpenID Connect Core 1.0
    /// section 5.3), when the issuer offers it.
    pub userinfo: Option<String>,
}

#[derive(Deserialize)]
struct RawDiscovery {
    issuer: String,
    authorization_endpoint: String,
    token_endpoint: String,
    jwks_uri: String,
    device_authorization_endpoint: Option<String>,
    revocation_endpoint: Option<String>,
    userinfo_endpoint: Option<String>,
}

/// The discovery document in `body`, for `issuer`.
///
/// # Errors
/// Why it is refused: not JSON of that shape, another issuer named (OpenID Connect Discovery
/// section 4.3), or an endpoint off the issuer's origin.
pub fn discovery(body: &[u8], issuer: &Issuer) -> Result<Discovery, String> {
    let raw: RawDiscovery = serde_json::from_slice(body)
        .map_err(|error| format!("the issuer's discovery document is not readable: {error}"))?;
    if raw.issuer != issuer.as_str() {
        return Err(format!(
            "the discovery document names the issuer {:?}, not {}",
            raw.issuer,
            issuer.as_str()
        ));
    }
    let held = |url: String| {
        if issuer.holds(&url) {
            Ok(url)
        } else {
            Err(format!(
                "the issuer's endpoint {url} is not on {}",
                issuer.origin()
            ))
        }
    };
    Ok(Discovery {
        authorization: held(raw.authorization_endpoint)?,
        token: held(raw.token_endpoint)?,
        device: raw.device_authorization_endpoint.map(held).transpose()?,
        revocation: raw.revocation_endpoint.map(held).transpose()?,
        jwks: held(raw.jwks_uri)?,
        userinfo: raw.userinfo_endpoint.map(held).transpose()?,
    })
}

/// A successful token answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tokens {
    /// The access token, kept in memory alone.
    pub access: Secret,
    /// Seconds it lasts, when the issuer says.
    pub expires_in: Option<u64>,
    /// The refresh token, the one thing kept on disk.
    pub refresh: Option<Secret>,
    /// The ID token, for a sign-in.
    pub id_token: Option<Secret>,
}

#[derive(Deserialize)]
struct RawTokens {
    access_token: String,
    token_type: String,
    expires_in: Option<u64>,
    refresh_token: Option<String>,
    id_token: Option<String>,
}

#[derive(Deserialize)]
struct RawError {
    error: String,
    error_description: Option<String>,
}

/// What a post to the token endpoint came to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TokenAnswer {
    /// Tokens.
    Tokens(Tokens),
    /// The issuer's refusal (RFC 6749 section 5.2, RFC 8628 section 3.5): its code, and words.
    Refused {
        /// The error code (`invalid_grant`, `authorization_pending`...).
        error: String,
        /// `error_description`, when given.
        words: Option<String>,
    },
    /// Neither: a status the issuer should not give, or a body that is not JSON of the shape;
    /// worth asking again (a server's own trouble, a proxy's page).
    Broken(String),
}

/// The answer of the token endpoint.
#[must_use]
pub fn token_answer(response: &Response) -> TokenAnswer {
    if response.status == 200 {
        return match serde_json::from_slice::<RawTokens>(&response.body) {
            // The daemon proves its key on every token request, so its tokens are bound to it
            // (RFC 9449 section 5): an answer of another type was not bound, and is not taken.
            Ok(raw) if raw.token_type.eq_ignore_ascii_case("dpop") => TokenAnswer::Tokens(Tokens {
                access: Secret::new(raw.access_token),
                expires_in: raw.expires_in,
                refresh: raw.refresh_token.map(Secret::new),
                id_token: raw.id_token.map(Secret::new),
            }),
            Ok(raw) => TokenAnswer::Broken(format!(
                "a token of type {:?}, not bound to the daemon's key (DPoP)",
                raw.token_type
            )),
            Err(error) => TokenAnswer::Broken(format!("the token answer is not readable: {error}")),
        };
    }
    refusal(response).map_or_else(
        || TokenAnswer::Broken(format!("the issuer answered {}", response.status)),
        |(error, words)| TokenAnswer::Refused { error, words },
    )
}

/// The issuer's error answer in `response` (RFC 6749 section 5.2: a 400, or 401 for a client
/// it does not know), as its code and words.
#[must_use]
pub fn refusal(response: &Response) -> Option<(String, Option<String>)> {
    if !matches!(response.status, 400 | 401) {
        return None;
    }
    let raw: RawError = serde_json::from_slice(&response.body).ok()?;
    Some((raw.error, raw.error_description))
}

/// A device authorization (RFC 8628 section 3.2).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeviceStart {
    /// The device code the token endpoint is asked with.
    pub device_code: Secret,
    /// The code the person types.
    pub user_code: String,
    /// Where the person goes: the address with the code in it when the issuer gives one.
    pub url: String,
    /// Seconds the codes last.
    pub expires_in: u64,
    /// Seconds between two asks, at least (5 when the issuer does not say).
    pub interval: u64,
}

#[derive(Deserialize)]
struct RawDevice {
    device_code: String,
    user_code: String,
    verification_uri: String,
    verification_uri_complete: Option<String>,
    expires_in: u64,
    interval: Option<u64>,
}

/// The device authorization in `response`, its address held to `issuer`'s origin.
///
/// # Errors
/// Why it is refused: the issuer's refusal, a body not of the shape, or an address elsewhere.
pub fn device_start(response: &Response, issuer: &Issuer) -> Result<DeviceStart, String> {
    if response.status != 200 {
        return Err(refusal(response).map_or_else(
            || format!("the issuer answered {}", response.status),
            |(error, words)| words.unwrap_or(error),
        ));
    }
    let raw: RawDevice = serde_json::from_slice(&response.body)
        .map_err(|error| format!("the device authorization is not readable: {error}"))?;
    let url = raw
        .verification_uri_complete
        .unwrap_or(raw.verification_uri);
    if !issuer.holds(&url) {
        return Err(format!(
            "the sign-in address {url} is not on {}",
            issuer.origin()
        ));
    }
    Ok(DeviceStart {
        device_code: Secret::new(raw.device_code),
        user_code: raw.user_code,
        url,
        expires_in: raw.expires_in,
        interval: raw.interval.unwrap_or(5).max(1),
    })
}
