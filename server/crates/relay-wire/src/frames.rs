//! The text frames (docs/RELAY.md, "Frames"): `{"challenge":…}`, `{"open":…}`,
//! `{"restarting":{"inMs":…}}` and `{"throttled":{"retryAfterMs":…}}` written by the relay;
//! `{"proof":{"key","sig"}}` and `{"hello":{"name","hostname","version","noise","admission",
//! "platform"?}}` read from a
//! device. A frame read holds exactly one member; a `hello` is at most `HELLO_MOST` bytes and may
//! carry members it does not know, so a newer daemon can say more.

use crate::bytes::fixed;
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use relay_domain::{Admission, Challenge, ClientWord, Hello, Platform, Span, StreamId};
use serde::Deserialize;
use serde_json::json;

/// The largest `hello` frame, in bytes.
pub const HELLO_MOST: usize = 8 * 1024;

/// `{"challenge":"<base64url>"}`.
#[must_use]
pub fn challenge_frame(challenge: &Challenge) -> String {
    json!({ "challenge": URL_SAFE_NO_PAD.encode(challenge.bytes()) }).to_string()
}

/// `{"open":"<stream id>"}`.
#[must_use]
pub fn open_frame(id: &StreamId) -> String {
    json!({ "open": id.as_str() }).to_string()
}

/// `{"restarting":{"inMs":N}}`.
#[must_use]
pub fn restarting_frame(within: Span) -> String {
    json!({ "restarting": { "inMs": within.millis() } }).to_string()
}

/// `{"client":"member"}` or `{"client":"guest"}`: the relay's first frame to a machine's end of a
/// stream (docs/RELAY.md, "Streams").
#[must_use]
pub fn client_frame(word: ClientWord) -> String {
    let who = match word {
        ClientWord::Member => "member",
        ClientWord::Guest => "guest",
    };
    json!({ "client": who }).to_string()
}

/// `{"throttled":{"retryAfterMs":N}}`.
#[must_use]
pub fn throttled_frame(after: Span) -> String {
    json!({ "throttled": { "retryAfterMs": after.millis() } }).to_string()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ProofFrame {
    proof: ProofBody,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ProofBody {
    key: String,
    sig: String,
}

/// The Ed25519 public key and signature of a `proof` frame.
#[must_use]
pub fn read_proof(text: &str) -> Option<([u8; 32], [u8; 64])> {
    let frame: ProofFrame = serde_json::from_str(text).ok()?;
    let key = fixed::<32>(&frame.proof.key)?;
    let sig = fixed::<64>(&frame.proof.sig)?;
    Some((key, sig))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct HelloFrame {
    hello: HelloBody,
}

#[derive(Deserialize)]
struct HelloBody {
    name: String,
    hostname: String,
    version: String,
    noise: String,
    /// `"account"` or `"log"`: every machine says how it admits (docs/RELAY.md, "The link"), so
    /// none, null or another word is a bad hello.
    admission: String,
    /// `"macos"`, `"linux"`, `"windows"` or `"android"`; another word is not said.
    platform: Option<serde_json::Value>,
}

/// The `hello` of a frame, when it is at most `HELLO_MOST` bytes and every field is taken.
#[must_use]
pub fn read_hello(text: &str) -> Option<Hello> {
    if text.len() > HELLO_MOST {
        return None;
    }
    let frame: HelloFrame = serde_json::from_str(text).ok()?;
    let h = frame.hello;
    let admission = Admission::parse(&h.admission)?;
    let platform = h
        .platform
        .as_ref()
        .and_then(serde_json::Value::as_str)
        .and_then(Platform::parse);
    let hello = Hello::new(&h.name, &h.hostname, &h.version, fixed::<32>(&h.noise)?).ok()?;
    Some(hello.admitting(admission, platform))
}

#[cfg(test)]
#[path = "frames_tests.rs"]
mod tests;
