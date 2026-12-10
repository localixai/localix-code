//! An enrolment's frames on the link (`docs/link.md`, "Enrolment"): `{"enroll": {<step>: {…}}}`,
//! text of at most 4 KiB, bytes as base64url, ids as hex. Reading is strict about every field a
//! step needs and leaves the relay free to add its own (`from`).

use localixd_contracts::wire::base64::{decode_url, encode_url};
use serde_json::{Map, Value, json};

use crate::bytes::{Limit, Text};
use crate::ids::KeyId;
use crate::sas::{RID_BYTES, Rid};

/// The greatest enrolment frame in bytes.
pub const MAX_FRAME_BYTES: usize = 4096;

/// Why an enrolment ended without a device added.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reason {
    /// A person said no on the approving device.
    Denied,
    /// The code typed was not the code shown.
    Mismatch,
    /// The revealed key did not match the commitment, or its proof did not hold.
    Commitment,
    /// A step did not come in time.
    Timeout,
    /// Another device answered first.
    Accepted,
    /// The account asked for too many enrolments.
    Limited,
    /// The person on either side cancelled.
    User,
}

impl Reason {
    /// The reason as the frame writes it.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Denied => "denied",
            Self::Mismatch => "mismatch",
            Self::Commitment => "commitment",
            Self::Timeout => "timeout",
            Self::Accepted => "accepted",
            Self::Limited => "limited",
            Self::User => "user",
        }
    }

    fn parse(text: &str) -> Option<Self> {
        [
            Self::Denied,
            Self::Mismatch,
            Self::Commitment,
            Self::Timeout,
            Self::Accepted,
            Self::Limited,
            Self::User,
        ]
        .into_iter()
        .find(|reason| reason.as_str() == text)
    }
}

/// A newcomer's request: who it is and its commitment.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Request {
    /// The request's id.
    pub rid: Rid,
    /// The newcomer's signing key.
    pub sign: [u8; 32],
    /// The newcomer's Noise key.
    pub noise: [u8; 32],
    /// The newcomer's name.
    pub name: Text,
    /// The newcomer's platform.
    pub platform: Text,
    /// Its commitment to its ephemeral key.
    pub commit: [u8; 32],
}

/// One enrolment frame.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Frame {
    /// The newcomer asks.
    Req(Request),
    /// An approver answers with its ephemeral key, signed.
    Acc {
        /// The request's id.
        rid: Rid,
        /// The approver's device id.
        signer: KeyId,
        /// Its ephemeral key.
        eph: [u8; 32],
        /// Its signature ([`acc_message`](crate::sas::acc_message)).
        sig: [u8; 64],
    },
    /// The newcomer reveals its ephemeral key and proves its signing key.
    Rev {
        /// The request's id.
        rid: Rid,
        /// The ephemeral key it committed to.
        eph: [u8; 32],
        /// Its signature over the transcript.
        pop: [u8; 64],
        /// The proof of possession of its log record.
        entry_pop: [u8; 64],
    },
    /// The approver added the newcomer at `seq`.
    Done {
        /// The request's id.
        rid: Rid,
        /// The `add_device` entry's place.
        seq: u64,
    },
    /// Either side, or the relay, ended the enrolment.
    Cancel {
        /// The request's id.
        rid: Rid,
        /// Why.
        reason: Reason,
    },
}

impl Frame {
    /// The request's id the frame is about.
    #[must_use]
    pub const fn rid(&self) -> &Rid {
        match self {
            Self::Req(request) => &request.rid,
            Self::Acc { rid, .. }
            | Self::Rev { rid, .. }
            | Self::Done { rid, .. }
            | Self::Cancel { rid, .. } => rid,
        }
    }

    /// The frame as the link's text.
    #[must_use]
    pub fn write(&self) -> String {
        let (step, body) = match self {
            Self::Req(r) => (
                "req",
                json!({"rid": b64(&r.rid), "signPub": b64(&r.sign), "noisePub": b64(&r.noise),
                    "name": r.name.as_str(), "platform": r.platform.as_str(),
                    "commit": b64(&r.commit)}),
            ),
            Self::Acc {
                rid,
                signer,
                eph,
                sig,
            } => (
                "acc",
                json!({"rid": b64(rid), "signer": signer.to_string(), "eph": b64(eph),
                    "sig": b64(sig)}),
            ),
            Self::Rev {
                rid,
                eph,
                pop,
                entry_pop,
            } => (
                "rev",
                json!({"rid": b64(rid), "eph": b64(eph), "pop": b64(pop),
                    "entryPop": b64(entry_pop)}),
            ),
            Self::Done { rid, seq } => ("done", json!({"rid": b64(rid), "seq": seq})),
            Self::Cancel { rid, reason } => (
                "cancel",
                json!({"rid": b64(rid), "reason": reason.as_str()}),
            ),
        };
        json!({"enroll": {step: body}}).to_string()
    }
}

/// An enrolment frame read off the link, with the sender's device id when the relay named it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Heard {
    /// The frame.
    pub frame: Frame,
    /// `from`: the device that sent it, as the relay proved it.
    pub from: Option<KeyId>,
}

/// Reads an enrolment frame; `None` for any other text, or one that breaks the format.
#[must_use]
pub fn read(text: &str) -> Option<Heard> {
    if text.len() > MAX_FRAME_BYTES {
        return None;
    }
    let value: Value = serde_json::from_str(text).ok()?;
    let steps = value.as_object()?.get("enroll")?.as_object()?;
    let [(step, body)] =
        <[(&String, &Value); 1]>::try_from(steps.iter().collect::<Vec<_>>()).ok()?;
    let body = body.as_object()?;
    let rid = bytes::<RID_BYTES>(body, "rid")?;
    let frame = match step.as_str() {
        "req" => Frame::Req(Request {
            rid,
            sign: bytes(body, "signPub")?,
            noise: bytes(body, "noisePub")?,
            name: Text::new(body.get("name")?.as_str()?, Limit::Name).ok()?,
            platform: Text::new(body.get("platform")?.as_str()?, Limit::Platform).ok()?,
            commit: bytes(body, "commit")?,
        }),
        "acc" => Frame::Acc {
            rid,
            signer: KeyId::parse(body.get("signer")?.as_str()?)?,
            eph: bytes(body, "eph")?,
            sig: bytes(body, "sig")?,
        },
        "rev" => Frame::Rev {
            rid,
            eph: bytes(body, "eph")?,
            pop: bytes(body, "pop")?,
            entry_pop: bytes(body, "entryPop")?,
        },
        "done" => Frame::Done {
            rid,
            seq: body.get("seq")?.as_u64()?,
        },
        "cancel" => Frame::Cancel {
            rid,
            reason: Reason::parse(body.get("reason")?.as_str()?)?,
        },
        _ => return None,
    };
    let from = match body.get("from") {
        Some(from) => Some(KeyId::parse(from.as_str()?)?),
        None => None,
    };
    Some(Heard { frame, from })
}

fn b64(bytes: &[u8]) -> String {
    encode_url(bytes)
}

fn bytes<const N: usize>(body: &Map<String, Value>, key: &str) -> Option<[u8; N]> {
    <[u8; N]>::try_from(decode_url(body.get(key)?.as_str()?).ok()?).ok()
}
