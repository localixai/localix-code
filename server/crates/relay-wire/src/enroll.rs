//! What a device sends on its link besides `hello` (docs/RELAY.md, "Token renewal",
//! "Enrollment"): `{"auth":"<bearer>"}`, and the enrollment frames `{"enroll":{"req"|"acc"|"rev"|
//! "done"|"cancel":{…}}}`. A frame is read whole into typed fields (bytes as base64url without
//! padding, of their exact lengths; ids as 32 lowercase hex) and forwarded as the relay writes it
//! again from those fields, so a frame passed on is never a device's own text. Unknown members of
//! a step are read past and not passed on. An enrollment frame is at most `ENROLL_MOST` bytes.

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use relay_domain::{CancelReason, DeviceId, LogField, LogText, Rid, Stage};
use serde::Deserialize;
use serde_json::{Value, json};

/// The largest enrollment frame, in bytes.
pub const ENROLL_MOST: usize = 4 * 1024;
/// The largest `auth` frame, in bytes: an access token with room.
pub const AUTH_MOST: usize = 8 * 1024;

/// A new device's request.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Request {
    /// The request's id.
    pub rid: Rid,
    /// Its Ed25519 key: the key it proved on its link.
    pub sign_pub: [u8; 32],
    /// Its X25519 key.
    pub noise_pub: [u8; 32],
    /// The name it asks for.
    pub name: LogText,
    /// Its platform.
    pub platform: LogText,
    /// The commitment to its ephemeral key.
    pub commit: [u8; 32],
}

/// One step of an enrollment.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Step {
    /// The new device asks (`req`).
    Request(Request),
    /// A trusted device accepts (`acc`).
    Accept {
        /// The request.
        rid: Rid,
        /// The accepting device.
        signer: DeviceId,
        /// Its ephemeral key.
        eph: [u8; 32],
        /// Its signature over the request.
        sig: [u8; 64],
    },
    /// The new device reveals its ephemeral key (`rev`).
    Reveal {
        /// The request.
        rid: Rid,
        /// Its ephemeral key.
        eph: [u8; 32],
        /// Its proof over the transcript.
        pop: [u8; 64],
        /// The `pop` of its entry in the log.
        entry_pop: [u8; 64],
    },
    /// The accepter added the device (`done`).
    Done {
        /// The request.
        rid: Rid,
        /// The entry that added it.
        seq: u64,
    },
    /// Either side stops (`cancel`).
    Cancel {
        /// The request.
        rid: Rid,
        /// Why.
        reason: CancelReason,
    },
}

impl Step {
    /// The request it belongs to.
    #[must_use]
    pub const fn rid(&self) -> &Rid {
        match self {
            Self::Request(r) => &r.rid,
            Self::Accept { rid, .. }
            | Self::Reveal { rid, .. }
            | Self::Done { rid, .. }
            | Self::Cancel { rid, .. } => rid,
        }
    }
}

/// A frame a device sends on its link.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum LinkFrame {
    /// A newer access token for the link.
    Auth(String),
    /// A step of an enrollment.
    Enroll(Step),
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AuthFrame {
    auth: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EnrollFrame {
    enroll: Body,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Body {
    Req(Req),
    Acc(Acc),
    Rev(Rev),
    Done(Done),
    Cancel(Cancel),
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Req {
    rid: String,
    sign_pub: String,
    noise_pub: String,
    name: String,
    platform: String,
    commit: String,
}

#[derive(Deserialize)]
struct Acc {
    rid: String,
    signer: String,
    eph: String,
    sig: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Rev {
    rid: String,
    eph: String,
    pop: String,
    entry_pop: String,
}

#[derive(Deserialize)]
struct Done {
    rid: String,
    seq: u64,
}

#[derive(Deserialize)]
struct Cancel {
    rid: String,
    reason: String,
}

/// The frame `text` is, when it is an `auth` or a whole enrollment step.
#[must_use]
pub fn read_link_frame(text: &str) -> Option<LinkFrame> {
    if text.len() <= AUTH_MOST
        && let Ok(frame) = serde_json::from_str::<AuthFrame>(text)
    {
        return Some(LinkFrame::Auth(frame.auth));
    }
    if text.len() > ENROLL_MOST {
        return None;
    }
    let frame: EnrollFrame = serde_json::from_str(text).ok()?;
    step(frame.enroll).map(LinkFrame::Enroll)
}

fn step(body: Body) -> Option<Step> {
    match body {
        Body::Req(r) => request(&r),
        Body::Acc(a) => Some(Step::Accept {
            rid: fixed(&a.rid)?,
            signer: DeviceId::parse(&a.signer)?,
            eph: fixed(&a.eph)?,
            sig: fixed(&a.sig)?,
        }),
        Body::Rev(r) => Some(Step::Reveal {
            rid: fixed(&r.rid)?,
            eph: fixed(&r.eph)?,
            pop: fixed(&r.pop)?,
            entry_pop: fixed(&r.entry_pop)?,
        }),
        Body::Done(d) => Some(Step::Done {
            rid: fixed(&d.rid)?,
            seq: d.seq,
        }),
        Body::Cancel(c) => Some(Step::Cancel {
            rid: fixed(&c.rid)?,
            reason: CancelReason::parse(&c.reason)?,
        }),
    }
}

/// A request whose name and platform the log would take.
fn request(r: &Req) -> Option<Step> {
    Some(Step::Request(Request {
        rid: fixed(&r.rid)?,
        sign_pub: fixed(&r.sign_pub)?,
        noise_pub: fixed(&r.noise_pub)?,
        name: LogText::new(LogField::Name, &r.name)?,
        platform: LogText::new(LogField::Platform, &r.platform)?,
        commit: fixed(&r.commit)?,
    }))
}

/// Exactly `N` bytes of base64url without padding.
fn fixed<const N: usize>(text: &str) -> Option<[u8; N]> {
    URL_SAFE_NO_PAD.decode(text).ok()?.try_into().ok()
}

fn b64(bytes: &[u8]) -> Value {
    Value::String(URL_SAFE_NO_PAD.encode(bytes))
}

/// The frame of `step` as the relay passes it on; a request carries `from`, its device's id.
#[must_use]
pub fn enroll_frame(step: &Step, from: &DeviceId) -> String {
    let (name, body) = match step {
        Step::Request(r) => (
            "req",
            json!({
                "rid": b64(&r.rid),
                "signPub": b64(&r.sign_pub),
                "noisePub": b64(&r.noise_pub),
                "name": r.name.as_str(),
                "platform": r.platform.as_str(),
                "commit": b64(&r.commit),
                "from": from.as_str(),
            }),
        ),
        Step::Accept {
            rid,
            signer,
            eph,
            sig,
        } => (
            "acc",
            json!({
                "rid": b64(rid), "signer": signer.as_str(), "eph": b64(eph), "sig": b64(sig),
            }),
        ),
        Step::Reveal {
            rid,
            eph,
            pop,
            entry_pop,
        } => (
            "rev",
            json!({
                "rid": b64(rid), "eph": b64(eph), "pop": b64(pop), "entryPop": b64(entry_pop),
            }),
        ),
        Step::Done { rid, seq } => ("done", json!({ "rid": b64(rid), "seq": seq })),
        Step::Cancel { rid, reason } => return cancel_frame(rid, *reason),
    };
    json!({ "enroll": { name: body } }).to_string()
}

/// `{"enroll":{"held":{"rid","stage","leftMs"}}}`: the request is kept, where it stands, and the
/// milliseconds to its deadline.
#[must_use]
pub fn held_frame(rid: &Rid, stage: Stage, left_ms: u64) -> String {
    json!({ "enroll": { "held": { "rid": b64(rid), "stage": stage.label(), "leftMs": left_ms } } })
        .to_string()
}

/// The stage label and the milliseconds left of a `held` frame the relay wrote.
#[must_use]
pub fn read_held(frame: &str) -> Option<(String, u64)> {
    let value: Value = serde_json::from_str(frame).ok()?;
    let held = value.get("enroll")?.get("held")?;
    let stage = held.get("stage")?.as_str()?.to_owned();
    Some((stage, held.get("leftMs")?.as_u64()?))
}

/// `{"enroll":{"cancel":{"rid","reason":"limited","retryAfterMs"}}}`.
#[must_use]
pub fn limited_frame(rid: &Rid, retry_after_ms: u64) -> String {
    let cancel = json!({ "rid": b64(rid), "reason": "limited", "retryAfterMs": retry_after_ms });
    json!({ "enroll": { "cancel": cancel } }).to_string()
}

/// `{"enroll":{"cancel":{"rid","reason"}}}`.
#[must_use]
pub fn cancel_frame(rid: &Rid, reason: CancelReason) -> String {
    json!({ "enroll": { "cancel": { "rid": b64(rid), "reason": reason.label() } } }).to_string()
}

#[cfg(test)]
#[path = "enroll_tests.rs"]
mod tests;
