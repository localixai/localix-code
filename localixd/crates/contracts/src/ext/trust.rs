//! The account's devices as their own trust log holds them (`docs/trust.md`): every machine of
//! the person's Localix Account that may reach another through the relay is in an append-only
//! log the devices themselves sign. These shapes read it (`_ai.localix/trust/state`), let a person
//! approve a new device by the six-digit code it shows (`_ai.localix/trust/requests`,
//! `_ai.localix/trust/approve`, `_ai.localix/trust/deny`), change it (`remove`, `rename`,
//! `enrollKey`), join it (`join`), and start it over after a conflict (`reset`). Who may is who
//! manages devices (S1).

use serde::{Deserialize, Serialize};

use crate::ext::machines::MachineId;
use crate::time::Timestamp;
use crate::wire::{Count, Meta, Open, Variant, present, text};

fn request_id(text: &str) -> Option<&str> {
    let url = |byte: &u8| byte.is_ascii_alphanumeric() || *byte == b'-' || *byte == b'_';
    (text.len() == 22 && text.as_bytes().iter().all(url)).then_some(text)
}

text!(
    /// An enrolment request: 16 random bytes the new device drew, as 22 base64url characters.
    RequestId,
    "an enrolment request id (22 base64url characters)",
    request_id
);

/// Where this machine stands with its account's log.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TrustStanding {
    /// Signed out, or no log has been read yet.
    Unknown,
    /// A device of the log: it may reach the account's other devices, and they it.
    Member,
    /// The account has a log and this machine is not in it.
    Outside,
    /// This machine asked to join and waits for a person to approve it on a device of the log.
    Joining,
    /// The relay served a log that does not continue the one kept here: a shorter one, another
    /// history, or another log. Nothing is taken until `localixd devices trust-reset`.
    Conflict,
    /// Another device of the account was shown another log than this one: connections between
    /// them are refused until a person settles it.
    Split,
}

impl Variant for TrustStanding {}

/// A device of the log.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct TrustDevice {
    /// Its device id.
    pub device: MachineId,
    /// Its name.
    pub name: String,
    /// Its platform: `macos`, `linux`, `windows`, `ios`, `android`, `browser`.
    pub platform: String,
    /// The log entry that added it.
    pub added: Count,
    /// Whether it is this machine.
    pub this: bool,
}

/// An enrolment key of the log not used yet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct TrustEnrollKey {
    /// The key's id.
    pub device: MachineId,
    /// What the person named it for.
    pub label: String,
    /// After when the relay takes no device it signs.
    pub expires_at: Timestamp,
}

/// This machine's own request to join, while it waits.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct TrustJoining {
    /// The request.
    pub rid: RequestId,
    /// The code to type on the approving device, once a device of the log has answered.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub code: Option<String>,
}

/// The log as this machine holds it: `_ai.localix/trust/state`'s answer, every
/// `_ai.localix/trust/changed`, and the answer of each call that changes it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct TrustState {
    /// Where this machine stands.
    pub standing: Open<TrustStanding>,
    /// This machine's device id.
    pub device: MachineId,
    /// The log's id, 32 hex characters, once a log is held.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub log_id: Option<String>,
    /// The last entry's place; 0 with no log.
    pub seq: Count,
    /// The last entry's hash, 64 hex characters, once a log is held.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub head: Option<String>,
    /// The log's fingerprint, `XXXX-XXXX-XXXX-XXXX`: two devices that show the same see one log.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub fingerprint: Option<String>,
    /// The devices of the log.
    pub devices: Vec<TrustDevice>,
    /// Its enrolment keys not used yet.
    pub enroll_keys: Vec<TrustEnrollKey>,
    /// This machine's request to join, while it waits.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub joining: Option<TrustJoining>,
    /// After this machine's request to join ended `limited`: when the relay takes a request
    /// again; absent once that moment passed or another request began.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub join_retry_at: Option<Timestamp>,
    /// What went wrong, in words, when there is more to say (a conflict, a split, a log the relay did not give).
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub problem: Option<String>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// A new device's request, as a device of the log holds it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct TrustRequest {
    /// The request.
    pub rid: RequestId,
    /// The new device's id.
    pub device: MachineId,
    /// The name it gave.
    pub name: String,
    /// Its platform.
    pub platform: String,
    /// Whether its code is ready to be typed: it showed the code on its screen.
    pub ready: bool,
}

/// `_ai.localix/trust/requests`' result: the requests waiting on this device. Listing them is
/// showing them to a person, so each new one is answered (the commitment's second step).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TrustRequestsResult {
    /// The requests, oldest first.
    pub requests: Vec<TrustRequest>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/trust/approve`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TrustApproveParams {
    /// The six digits the new device shows (spaces are ignored).
    pub code: String,
    /// The request; without it, the code is matched among every request ready.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rid: Option<RequestId>,
    /// The new device's role on this machine, written in the same act once it is in the log;
    /// without it the device joins with no role here.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grant: Option<crate::ext::roles::RoleGrant>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/trust/approve`'s result: the device that joined, and why the role asked for it
/// here was not kept when it was not (it joined all the same, with no role here).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct TrustApproveResult {
    /// The device that joined.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device: Option<MachineId>,
    /// Why the role asked for it here was not written.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grant_error: Option<String>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/trust/deny`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TrustDenyParams {
    /// The request.
    pub rid: RequestId,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/trust/remove`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TrustRemoveParams {
    /// The device, or the enrolment key not used yet, to remove.
    pub device: MachineId,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/trust/rename`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TrustRenameParams {
    /// The device.
    pub device: MachineId,
    /// Its new name, 1 to 64 bytes once trimmed.
    pub name: String,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/trust/join`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct TrustJoinParams {
    /// An enrolment key, `lxe_…`, to join with unattended; without one, a device of the log
    /// approves this machine by its code.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enroll_key: Option<String>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/trust/enrollKey`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct TrustEnrollKeyParams {
    /// What the key is for, 1 to 64 bytes once trimmed.
    pub label: String,
    /// How long it may be used, in seconds: one hour unless said, at most a day.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ttl_seconds: Option<Count>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/trust/enrollKey`'s result: the key, shown once.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct TrustEnrollKeyResult {
    /// The key's id in the log.
    pub device: MachineId,
    /// The key, `lxe_…`: a secret, for one machine to join with, once.
    pub key: String,
    /// After when it is refused.
    pub expires_at: Timestamp,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// Which side of an enrolment a note is about.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TrustSide {
    /// Another device asks this one's person to approve it.
    Approve,
    /// This machine asks to join.
    Join,
}

impl Variant for TrustSide {}

/// How an enrolment ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TrustEnded {
    /// The device was added to the log.
    Added,
    /// The person on the approving device said no.
    Denied,
    /// The code typed was not the code shown.
    Mismatch,
    /// The new device's revealed key or its proof did not hold.
    Commitment,
    /// A step did not come in time.
    Timeout,
    /// Another device of the log answered first.
    Accepted,
    /// The account asked for too many enrolments at once.
    Limited,
    /// Cancelled by a person.
    User,
    /// Every device of the log declined it: each was in another enrolment.
    Busy,
    /// Every device of the log declined it: none could take requests then.
    Unavailable,
    /// The device that accepted it can no longer finish.
    ApproverGone,
    /// The log refused the add the approving device posted.
    TrustConflict,
}

impl Variant for TrustEnded {}

/// `_ai.localix/trust/request`: a step of an enrolment, on either side.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TrustRequestNote {
    /// The request.
    pub rid: RequestId,
    /// Which side this device is on.
    pub side: Open<TrustSide>,
    /// The new device's name.
    pub name: String,
    /// Its platform.
    pub platform: String,
    /// The code the new device shows, once both sides have it (the joining side only).
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub code: Option<String>,
    /// How it ended, once it has.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub ended: Option<Open<TrustEnded>>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(
    TrustDevice,
    TrustEnrollKey,
    TrustJoining,
    TrustState,
    TrustRequest,
    TrustRequestsResult,
    TrustApproveParams,
    TrustApproveResult,
    TrustDenyParams,
    TrustRemoveParams,
    TrustRenameParams,
    TrustJoinParams,
    TrustEnrollKeyParams,
    TrustEnrollKeyResult,
    TrustRequestNote,
);
