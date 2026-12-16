//! The relay's side of the wire (docs/RELAY.md, "Pages"): what the service sends for a ticket and a
//! renewal, and what the relay answers, read: `{"ticket","expires_in"}` and `{"exp"}`.

use serde::Deserialize;
use serde_json::json;
use session_domain::{DeviceId, Purpose};

#[derive(Deserialize)]
struct Ticket {
    ticket: String,
    expires_in: u64,
}

#[derive(Deserialize)]
struct Renewed {
    exp: u64,
}

/// `POST /v1/ticket`'s body for `purpose`.
#[must_use]
pub fn ticket_ask_body(purpose: &Purpose) -> Vec<u8> {
    let body = match purpose {
        Purpose::Connect(device) => json!({ "purpose": "connect", "device": device.as_str() }),
        Purpose::Enroll => json!({ "purpose": "enroll" }),
    };
    body.to_string().into_bytes()
}

/// `POST /v1/renew`'s body for `device`.
#[must_use]
pub fn renew_body(device: &DeviceId) -> Vec<u8> {
    json!({ "device": device.as_str() })
        .to_string()
        .into_bytes()
}

/// The relay's ticket and its life.
#[must_use]
pub fn read_ticket(body: &[u8]) -> Option<(String, u64)> {
    let t: Ticket = serde_json::from_slice(body).ok()?;
    (!t.ticket.is_empty()).then_some((t.ticket, t.expires_in))
}

/// The deadline the relay moved the sockets to.
#[must_use]
pub fn read_renewed(body: &[u8]) -> Option<u64> {
    serde_json::from_slice::<Renewed>(body).ok().map(|r| r.exp)
}

#[cfg(test)]
#[path = "relay_tests.rs"]
mod tests;
