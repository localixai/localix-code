//! A page's ticket on the wire (docs/RELAY.md, "Pages"): `POST /v1/ticket` asks one for a
//! purpose, `{"purpose":"connect","device":"<id>"}` or `{"purpose":"enroll"}`, and is answered
//! `{"ticket":"<base64url of 32 bytes>","expires_in":<seconds>}`; a socket carries the ticket in
//! its address, `?ticket=…`, read back into its 32 bytes. And `POST /v1/renew`, which names the
//! page's own device, `{"device":"<id>"}`, and is answered `{"exp":<unix seconds>}`.

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use relay_domain::{DeviceId, Purpose};
use serde::Deserialize;

/// The most bytes a ticket's request may be.
pub const TICKET_ASK_MOST: usize = 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Ask {
    purpose: String,
    device: Option<String>,
}

/// The purpose `body` asks a ticket for, when it reads as one.
#[must_use]
pub fn read_ticket_ask(body: &[u8]) -> Option<Purpose> {
    if body.len() > TICKET_ASK_MOST {
        return None;
    }
    let ask: Ask = serde_json::from_slice(body).ok()?;
    match (ask.purpose.as_str(), ask.device) {
        ("enroll", None) => Some(Purpose::Enroll),
        ("connect", Some(device)) => DeviceId::parse(&device).map(Purpose::Connect),
        _ => None,
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Renew {
    device: String,
}

/// The device a renewal names, when `body` reads as one.
#[must_use]
pub fn read_renew_ask(body: &[u8]) -> Option<DeviceId> {
    if body.len() > TICKET_ASK_MOST {
        return None;
    }
    let ask: Renew = serde_json::from_slice(body).ok()?;
    DeviceId::parse(&ask.device)
}

/// The answer to a renewal: when the device's sockets now end.
#[must_use]
pub fn renew_json(exp: u64) -> String {
    serde_json::json!({ "exp": exp }).to_string()
}

/// The answer to a ticket's request.
#[must_use]
pub fn ticket_json(ticket: &[u8; 32], expires_in: u64) -> String {
    serde_json::json!({ "ticket": URL_SAFE_NO_PAD.encode(ticket), "expires_in": expires_in })
        .to_string()
}

/// The ticket of a socket's query (`ticket=<base64url>` among its pairs), when it reads as one.
#[must_use]
pub fn read_ticket(query: &str) -> Option<[u8; 32]> {
    let text = query
        .split('&')
        .find_map(|pair| pair.strip_prefix("ticket="))?;
    URL_SAFE_NO_PAD.decode(text).ok()?.try_into().ok()
}

#[cfg(test)]
#[path = "ticket_tests.rs"]
mod tests;
