//! The page's side of the wire (docs/SESSION.md, "What the page asks"): a ticket's ask and a
//! keep's ask read strictly (another shape, an unknown member or over 1 KiB is malformed), and the
//! answers written: who is signed in, a ticket, a deadline, a refusal.

use serde::Deserialize;
use serde_json::json;
use session_domain::{DeviceId, Profile, Purpose};

/// The largest ask a page may send, in bytes.
pub const MAX_ASK: usize = 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct TicketAsk {
    purpose: String,
    device: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct KeepAsk {
    device: String,
}

/// `POST /auth/ticket`'s body: `{"purpose":"connect","device":"<32 hex>"}` or
/// `{"purpose":"enroll"}`; none for anything else.
#[must_use]
pub fn read_ticket_ask(body: &[u8]) -> Option<Purpose> {
    if body.len() > MAX_ASK {
        return None;
    }
    let ask: TicketAsk = serde_json::from_slice(body).ok()?;
    match (ask.purpose.as_str(), ask.device) {
        ("connect", Some(device)) => DeviceId::parse(&device).map(Purpose::Connect),
        ("enroll", None) => Some(Purpose::Enroll),
        _ => None,
    }
}

/// `POST /auth/keep`'s body: `{"device":"<32 hex>"}`; none for anything else.
#[must_use]
pub fn read_keep(body: &[u8]) -> Option<DeviceId> {
    if body.len() > MAX_ASK {
        return None;
    }
    let ask: KeepAsk = serde_json::from_slice(body).ok()?;
    DeviceId::parse(&ask.device)
}

/// `GET /auth/session` signed in.
#[must_use]
pub fn session_body(
    issuer: &str,
    sub: &str,
    relay: &str,
    client: &str,
    profile: &Profile,
) -> Vec<u8> {
    let body = json!({
        "signedIn": true,
        "account": { "issuer": issuer, "sub": sub },
        "relay": relay,
        "client": client,
        "profile": {
            "name": profile.name,
            "email": profile.email,
            "login": profile.login,
            "picture": profile.picture,
        },
    });
    body.to_string().into_bytes()
}

/// `GET /auth/session` with nobody signed in.
#[must_use]
pub fn signed_out_body() -> Vec<u8> {
    br#"{"signedIn":false}"#.to_vec()
}

/// `POST /auth/ticket`'s answer.
#[must_use]
pub fn ticket_body(ticket: &str, token_digest: &str, expires_in: u64, deadline: u64) -> Vec<u8> {
    let body = json!({ "ticket": ticket, "tokenDigest": token_digest, "expiresIn": expires_in, "deadline": deadline });
    body.to_string().into_bytes()
}

/// `POST /auth/keep`'s answer.
#[must_use]
pub fn keep_body(deadline: u64) -> Vec<u8> {
    json!({ "deadline": deadline }).to_string().into_bytes()
}

/// A `wait` that is not one revision.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BadWait;

/// The `wait` of `GET /auth/computers`: none when absent, a revision of 1 to 64 letters and
/// digits; given twice or of another form, refused.
///
/// # Errors
/// When `wait` is empty, of another form, or given twice.
pub fn read_wait(query: Option<&str>) -> Result<Option<String>, BadWait> {
    let mut found = None;
    for pair in query
        .unwrap_or_default()
        .split('&')
        .filter(|p| !p.is_empty())
    {
        let Some(value) = pair.strip_prefix("wait=") else {
            continue;
        };
        let word =
            (1..=64).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_alphanumeric());
        if found.is_some() || !word {
            return Err(BadWait);
        }
        found = Some(value.to_owned());
    }
    Ok(found)
}

/// The media type of a refusal's body (RFC 9457).
pub const PROBLEM: &str = "application/problem+json";

/// A refusal of `status`, titled `title`: problem details (RFC 9457) whose `error`, an extension
/// member, is the service's own word for why (docs/SESSION.md).
#[must_use]
pub fn error_body(status: u16, title: &str, code: &str) -> Vec<u8> {
    json!({ "type": "about:blank", "title": title, "status": status, "error": code })
        .to_string()
        .into_bytes()
}

#[cfg(test)]
#[path = "page_tests.rs"]
mod tests;
