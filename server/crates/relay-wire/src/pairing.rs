//! A machine's invites on its link (docs/RELAY.md, "Guests"): `{"pairing":{"nameplate",
//! "expiresInMs"}}` while it holds an invite under a nameplate, `{"paired":"<nameplate>"}` once
//! the invite is taken. A frame of another shape, a nameplate that is not one, or one over
//! `PAIRING_MOST` bytes reads as nothing.

use relay_domain::{Nameplate, Span};
use serde::Deserialize;

/// The most a pairing frame may be.
pub const PAIRING_MOST: usize = 256;

/// The longest an invite is held for: a machine's own invites last ten minutes.
const HELD_MOST_MS: u64 = 60 * 60 * 1000;

/// What a machine says of its invites.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Pairing {
    /// It holds an invite under the nameplate for the span (at most an hour).
    Hold(Nameplate, Span),
    /// The invite under the nameplate is taken: route no more on it.
    Withdraw(Nameplate),
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct HoldFrame {
    pairing: HoldBody,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct HoldBody {
    nameplate: String,
    expires_in_ms: u64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WithdrawFrame {
    paired: String,
}

/// `text` as a pairing frame.
#[must_use]
pub fn read_pairing(text: &str) -> Option<Pairing> {
    if text.len() > PAIRING_MOST {
        return None;
    }
    if let Ok(frame) = serde_json::from_str::<HoldFrame>(text) {
        let span = Span::from_millis(frame.pairing.expires_in_ms.min(HELD_MOST_MS));
        return Nameplate::parse(&frame.pairing.nameplate).map(|n| Pairing::Hold(n, span));
    }
    let frame: WithdrawFrame = serde_json::from_str(text).ok()?;
    Nameplate::parse(&frame.paired).map(Pairing::Withdraw)
}

#[cfg(test)]
#[path = "pairing_tests.rs"]
mod tests;
