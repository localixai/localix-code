//! The person's Localix Account on this machine: the daemon is its one holder (`docs/account.md`).
//! A client reads where the sign-in stands (`_ai.localix/auth/status`), starts one
//! (`_ai.localix/auth/begin`) and opens the address it is given, then listens for
//! `_ai.localix/auth/changed`: the waiting for the person is the daemon's, never the client's. No
//! token or code a sign-in exchanges is ever in these shapes; only the account's name and the
//! address and code a person needs.

use serde::{Deserialize, Serialize};

use crate::ext::remote::{LinkState, RemoteState};
use crate::time::Timestamp;
use crate::wire::{Meta, Open, Variant, present, text};

mod issuer;

pub use issuer::{Issuer, origin};

/// How long an attempt may wait for the person, in milliseconds, unless the server says less.
pub const ATTEMPT_MS: u64 = 10 * 60_000;

/// The client id the daemon signs in as, a public native client (RFC 8252).
pub const CLIENT_ID: &str = "localixd";

/// The issuer the daemon signs in with unless `daemon.toml` names another (`[account] issuer`).
pub const DEFAULT_ISSUER: &str = "https://id.localix.ai";

fn attempt_id(text: &str) -> Option<&str> {
    let digit = |byte: &u8| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte);
    (text.len() == 32 && text.as_bytes().iter().all(digit)).then_some(text)
}

text!(
    /// One sign-in attempt: 16 random bytes as 32 lower-case hex characters.
    AttemptId,
    "a sign-in attempt id (32 lower-case hex characters)",
    attempt_id
);

impl AttemptId {
    /// The id 16 bytes stand for, as 32 lower-case hex characters.
    #[must_use]
    pub fn from_bytes(bytes: [u8; 16]) -> Self {
        use std::fmt::Write as _;
        let mut text = String::with_capacity(32);
        for byte in bytes {
            let _ = write!(text, "{byte:02x}");
        }
        Self(text)
    }
}

/// How a sign-in is carried out.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AuthHow {
    /// In a browser on this machine: the daemon listens on a loopback port for the answer.
    Browser,
    /// With a code typed on any device: for a machine with no browser.
    Code,
}

impl Variant for AuthHow {}

/// Where the sign-in stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AuthState {
    /// No account: never signed in, or the person signed out.
    SignedOut,
    /// An attempt waits for the person (`attempt` says where).
    SigningIn,
    /// Signed in (`account` says as whom).
    SignedIn,
    /// Was signed in, and the server no longer takes the sign-in (`reason` says why): the person
    /// signs in again. Kept apart from a sign-out, which was the person's own.
    NeedsLogin,
}

impl Variant for AuthState {}

/// Why a sign-in is no longer taken.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NeedsLoginReason {
    /// The server refused to renew it: it was revoked, or it ran out.
    RefreshRefused,
    /// `daemon.toml` names another issuer than the one the account is of.
    IssuerChanged,
}

impl Variant for NeedsLoginReason {}

/// Why an attempt ended without a sign-in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AuthEndedWhy {
    /// A client cancelled it (`_ai.localix/auth/cancel`).
    Cancelled,
    /// An attempt of the other way began in its place.
    Replaced,
    /// Its time ran out before the person finished.
    Expired,
    /// The person, or the server, said no.
    Denied,
    /// Anything else went wrong: `message` says what.
    Failed,
}

impl Variant for AuthEndedWhy {}

/// The account the daemon is signed in as: its ID token's `sub`, and what the issuer said of the
/// person in the ID token or at its UserInfo endpoint (OpenID Connect Core 1.0 section 5.3).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct LocalixAccount {
    /// The issuer, `https://id.localix.ai` unless `daemon.toml` names another.
    pub issuer: String,
    /// The account's id at the issuer (`sub`).
    pub subject: String,
    /// Its email, when the issuer gave one.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub email: Option<String>,
    /// Whether the issuer verified the email, when it said.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub email_verified: Option<bool>,
    /// Its name, when the issuer gave one.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub name: Option<String>,
    /// The short name the person goes by at the issuer (`preferred_username`), when it gave one:
    /// what a client shows where there is no name.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub login: Option<String>,
    /// The person's picture as a `data:` URL (PNG, JPEG, GIF or WebP, at most 256 KiB), which
    /// the daemon fetched from the profile's `picture` and keeps: a client shows it as it is,
    /// fetching nothing itself, and has it offline too. Absent while there is none, or while it
    /// could not be fetched.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub picture: Option<String>,
}

/// An attempt that waits for the person.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct AuthAttempt {
    /// The attempt.
    pub attempt_id: AttemptId,
    /// How it is carried out.
    pub how: Open<AuthHow>,
    /// The address the person opens: always on the issuer's origin.
    pub url: String,
    /// The code the person types at `url`, for a sign-in by code.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub user_code: Option<String>,
    /// When it ends unfinished.
    pub expires_at: Timestamp,
}

/// The last attempt that ended without a sign-in, and why.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct AuthEnded {
    /// The attempt.
    pub attempt_id: AttemptId,
    /// Why it ended.
    pub why: Open<AuthEndedWhy>,
    /// What went wrong, in words, when there is more to say.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub message: Option<String>,
}

/// Where the sign-in stands, whole: `_ai.localix/auth/status`'s answer and every
/// `_ai.localix/auth/changed`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct AuthSnapshot {
    /// Where it stands.
    pub state: Open<AuthState>,
    /// The account: signed in as, or the one that needs signing in again.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub account: Option<LocalixAccount>,
    /// The attempt that waits for the person, while signing in.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub attempt: Option<AuthAttempt>,
    /// Why the person must sign in again, while it needs a login.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub reason: Option<Open<NeedsLoginReason>>,
    /// The last attempt that ended without a sign-in, until another begins.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub ended: Option<AuthEnded>,
    /// What the person should know is wrong: the account could not be kept on disk, or read.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub problem: Option<String>,
    /// Whether remote access is on (`docs/link.md`, "Remote access"); absent from a daemon whose
    /// relay is off, and from one before it.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub remote: Option<Open<RemoteState>>,
    /// What the link to the relay is doing now; absent where `remote` is.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub link: Option<Open<LinkState>>,
}

impl AuthSnapshot {
    /// Nobody signed in, nothing waiting, nothing wrong.
    #[must_use]
    pub const fn signed_out() -> Self {
        Self {
            state: Open::Known(AuthState::SignedOut),
            account: None,
            attempt: None,
            reason: None,
            ended: None,
            problem: None,
            remote: None,
            link: None,
        }
    }
}

/// `_ai.localix/auth/status`'s result: the snapshot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct AuthStatusResult {
    /// Where the sign-in stands.
    #[serde(flatten)]
    pub snapshot: AuthSnapshot,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/auth/begin`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct AuthBeginParams {
    /// How the person will sign in.
    pub how: AuthHow,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/auth/begin`'s result: what the person opens, and the code they type there.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct AuthBeginResult {
    /// The attempt, for `_ai.localix/auth/cancel` and to match `_ai.localix/auth/changed`.
    pub attempt_id: AttemptId,
    /// The address the person opens: always on the issuer's origin.
    pub url: String,
    /// The code the person types at `url`, for a sign-in by code.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub user_code: Option<String>,
    /// When it ends unfinished.
    pub expires_at: Timestamp,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/auth/cancel`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct AuthCancelParams {
    /// The attempt to end.
    pub attempt_id: AttemptId,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/auth/signOut`'s result: signed out here, and whether the server forgot it too.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct AuthSignOutResult {
    /// Whether the server revoked the sign-in (RFC 7009); false when it could not be reached,
    /// and the daemon forgot it all the same.
    pub revoked: bool,
    /// Why the server did not revoke it, in words.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub message: Option<String>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(
    LocalixAccount,
    AuthAttempt,
    AuthEnded,
    AuthSnapshot,
    AuthStatusResult,
    AuthBeginParams,
    AuthBeginResult,
    AuthCancelParams,
    AuthSignOutResult,
);
