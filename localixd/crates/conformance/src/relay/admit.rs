//! The fake relay's admission (docs/link.md, "Admission"), as the relay admits a connection: the
//! subprotocol `localix-relay.v1` (426 without it); a bearer the fake issuer signed for this
//! relay's address and the client `localixd`, not yet expired (401 for any other); then a challenge
//! and the device's proof over the origin, the challenge and the token. The signed message is
//! built here from the document alone, not by the daemon's code, so a proof the daemon makes
//! another way is refused (4403).

use crate::issuer::claims;
use ed25519_dalek::{Signature, VerifyingKey};
use localixd_contracts::relay::PROTOCOL;
use localixd_contracts::wire::base64::{decode_url, encode_url};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::fmt::Write as _;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

/// What every proof signs first, then a zero byte.
const LABEL: &[u8] = b"localix-relay/1 proof";

/// Challenges made so far: each new one differs even within one clock tick.
static MADE: AtomicU64 = AtomicU64::new(0);

/// Whether a `sec-websocket-protocol` header offers the relay's protocol.
pub(super) fn speaks(offered: Option<&str>) -> bool {
    offered.is_some_and(|list| list.split(',').any(|name| name.trim() == PROTOCOL))
}

/// Who a bearer is: the token and its account (`sub`), when the fake issuer signed it for
/// `origin` and `localixd` and it has not expired.
pub(super) fn bearer(authorization: Option<&str>, origin: &str) -> Option<(String, String)> {
    let token = authorization?.strip_prefix("Bearer ")?;
    let claims = claims(token)?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_secs();
    let fits = claims["aud"] == origin
        && claims["client_id"] == "localixd"
        && claims["exp"].as_u64().is_some_and(|exp| exp > now);
    let account = claims["sub"].as_str().filter(|_| fits)?;
    Some((token.to_owned(), account.to_owned()))
}

/// When a token the fake issuer signed runs out (`exp`, unix seconds).
pub(super) fn expires(token: &str) -> Option<u64> {
    claims(token)?["exp"].as_u64()
}

/// A fresh challenge and its frame, `{"challenge":"<base64url of 32 bytes>"}`.
pub(super) fn challenge() -> ([u8; 32], String) {
    let mut hash = Sha256::new();
    hash.update(MADE.fetch_add(1, Ordering::Relaxed).to_be_bytes());
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_nanos());
    hash.update(nanos.to_be_bytes());
    hash.update(std::process::id().to_be_bytes());
    let bytes: [u8; 32] = hash.finalize().into();
    let frame = json!({ "challenge": encode_url(&bytes) }).to_string();
    (bytes, frame)
}

/// The device a proof frame proves, `{"proof":{"key","sig"}}`: its id, when the signature is
/// its key's over `(origin, challenge, token)` by RFC 8032's strict rule.
pub(super) fn proved(
    frame: &str,
    origin: &str,
    challenge: &[u8; 32],
    token: &str,
) -> Option<String> {
    let value: Value = serde_json::from_str(frame).ok()?;
    let proof = value.get("proof")?;
    let bytes = |name: &str| decode_url(proof.get(name)?.as_str()?).ok();
    let key: [u8; 32] = bytes("key")?.try_into().ok()?;
    let signature: [u8; 64] = bytes("sig")?.try_into().ok()?;
    let mut message = LABEL.to_vec();
    message.push(0);
    message.extend_from_slice(&u16::try_from(origin.len()).ok()?.to_be_bytes());
    message.extend_from_slice(origin.as_bytes());
    message.extend_from_slice(challenge);
    message.extend_from_slice(&Sha256::digest(token.as_bytes()));
    VerifyingKey::from_bytes(&key)
        .ok()?
        .verify_strict(&message, &Signature::from_bytes(&signature))
        .ok()?;
    Some(device(&key))
}

/// A device's id, as the relay derives it: the first 16 bytes of its key's SHA-256, in hex.
pub(super) fn device(key: &[u8; 32]) -> String {
    Sha256::digest(key)
        .iter()
        .take(16)
        .fold(String::with_capacity(32), |mut id, byte| {
            // Writing to a String cannot fail.
            let _written = write!(id, "{byte:02x}");
            id
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_protocol_is_found_in_a_list() {
        assert!(speaks(Some("other, localix-relay.v1")));
        assert!(!speaks(Some("localix-relay.v2")));
        assert!(!speaks(None));
    }

    /// The recorded vector (V4, `crates/e2e/tests/fixtures/interop.json`, `proof`): its proof
    /// frame proves its device, and the same proof for another origin or token proves nothing.
    #[test]
    fn the_recorded_proof_proves_its_device() {
        let vectors: Value =
            serde_json::from_str(include_str!("../../../e2e/tests/fixtures/interop.json")).unwrap();
        let proof = &vectors["proof"];
        let text = |name: &str| proof[name].as_str().unwrap();
        let frame = proof["frames"]["proof"].as_str().unwrap();
        let challenge: [u8; 32] = [2; 32];
        assert_eq!(text("challenge"), "02".repeat(32));
        let device = proved(frame, text("origin"), &challenge, text("token"));
        assert_eq!(device.as_deref(), Some(text("device")));
        assert!(proved(frame, "https://other.example", &challenge, text("token")).is_none());
        assert!(proved(frame, text("origin"), &challenge, "another").is_none());
    }

    #[test]
    fn a_proof_of_another_shape_proves_nothing() {
        let (bytes, _frame) = challenge();
        assert!(proved("{\"proof\":{}}", "http://x", &bytes, "t").is_none());
        assert!(proved("not json", "http://x", &bytes, "t").is_none());
        assert_ne!(challenge().0, challenge().0);
    }
}
