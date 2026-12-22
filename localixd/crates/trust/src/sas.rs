//! The short code of an enrolment, by commit then reveal (`docs/trust.md`, "Enrolment"). The
//! newcomer commits to its ephemeral key before it sees the approver's; the approver signs its
//! own; then the newcomer reveals. Neither side, nor a relay between them, can choose its key
//! after seeing the other's, so a relay that answers for both sides matches the six digits with
//! odds of one in a million for each request the approving device answers. How many it answers is
//! the shell's to bound: localixd gives eight answers in five minutes.

use std::fmt;

use hkdf::Hkdf;
use sha2::{Digest as _, Sha256};

use crate::bytes::{Text, Writer};

/// What the commitment hashes, before its fields.
const COMMIT_CONTEXT: &[u8] = b"localix-sas/1 commit\0";
/// What the approver's signature covers, before its fields.
const ACC_CONTEXT: &[u8] = b"localix-sas/1 acc\0";
/// What the transcript hashes, before its fields.
const T_CONTEXT: &[u8] = b"localix-sas/1 T\0";
/// The code's HKDF info.
const CODE_INFO: &[u8] = b"localix-sas/1 code";
/// What the newcomer's proof over the transcript signs, before it.
const POP_CONTEXT: &[u8] = b"localix-sas/1 pop\0";

/// Bytes of a request's id.
pub const RID_BYTES: usize = 16;

/// A request's id: 16 random bytes the newcomer draws.
pub type Rid = [u8; RID_BYTES];

/// `commit = SHA-256("localix-sas/1 commit" 0x00 || rid || signPub || eN)`.
#[must_use]
pub fn commit(rid: &Rid, sign: &[u8; 32], ephemeral: &[u8; 32]) -> [u8; 32] {
    let bytes = Writer::default()
        .raw(COMMIT_CONTEXT)
        .raw(rid)
        .raw(sign)
        .raw(ephemeral)
        .finish();
    Sha256::digest(bytes).into()
}

/// What the approver signs: `"localix-sas/1 acc" 0x00 || rid || commit || eA`.
#[must_use]
pub fn acc_message(rid: &Rid, commit: &[u8; 32], ephemeral: &[u8; 32]) -> Vec<u8> {
    Writer::default()
        .raw(ACC_CONTEXT)
        .raw(rid)
        .raw(commit)
        .raw(ephemeral)
        .finish()
}

/// Everything both sides saw, which the code is bound to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Transcript<'a> {
    /// The request's id.
    pub rid: &'a Rid,
    /// The newcomer's signing key.
    pub sign: &'a [u8; 32],
    /// The newcomer's Noise key.
    pub noise: &'a [u8; 32],
    /// The approver's signing key.
    pub approver: &'a [u8; 32],
    /// The newcomer's commitment.
    pub commit: &'a [u8; 32],
    /// The newcomer's ephemeral key.
    pub newcomer_ephemeral: &'a [u8; 32],
    /// The approver's ephemeral key.
    pub approver_ephemeral: &'a [u8; 32],
    /// The newcomer's name.
    pub name: &'a Text,
    /// The newcomer's platform.
    pub platform: &'a Text,
}

impl Transcript<'_> {
    /// `T = SHA-256("localix-sas/1 T" 0x00 || rid || signPub_N || noisePub_N || K_A || commit ||
    /// eN || eA || str name || str platform)`.
    #[must_use]
    pub fn hash(&self) -> [u8; 32] {
        let bytes = Writer::default()
            .raw(T_CONTEXT)
            .raw(self.rid)
            .raw(self.sign)
            .raw(self.noise)
            .raw(self.approver)
            .raw(self.commit)
            .raw(self.newcomer_ephemeral)
            .raw(self.approver_ephemeral)
            .text(self.name)
            .text(self.platform)
            .finish();
        Sha256::digest(bytes).into()
    }
}

/// What the newcomer's proof signs: `"localix-sas/1 pop" 0x00 || T`.
#[must_use]
pub fn pop_message(transcript: &[u8; 32]) -> Vec<u8> {
    Writer::default().raw(POP_CONTEXT).raw(transcript).finish()
}

/// The six digits both screens show.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub struct Code(u32);

impl Code {
    /// The code of a shared secret and a transcript: `HKDF-SHA256(salt = T, ikm = shared,
    /// info = "localix-sas/1 code", L = 8)` as a big-endian number, modulo a million.
    #[must_use]
    pub fn derive(shared: &[u8; 32], transcript: &[u8; 32]) -> Self {
        let mut okm = [0; 8];
        // Eight bytes are far below HKDF-SHA256's limit of 255 blocks, so this cannot fail.
        let _ = Hkdf::<Sha256>::new(Some(transcript), shared).expand(CODE_INFO, &mut okm);
        let code = u64::from_be_bytes(okm) % 1_000_000;
        Self(u32::try_from(code).unwrap_or(0))
    }

    /// A code as a person types it: six digits, spaces anywhere.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        let digits: String = text.chars().filter(|c| !c.is_whitespace()).collect();
        if digits.len() != 6 || !digits.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        digits.parse().ok().map(Self)
    }

    /// The code as a number below a million.
    #[must_use]
    pub const fn value(self) -> u32 {
        self.0
    }
}

impl fmt::Display for Code {
    /// Six digits in two groups, `482 913`.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:03} {:03}", self.0 / 1000, self.0 % 1000)
    }
}

impl fmt::Debug for Code {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Code({self})")
    }
}
