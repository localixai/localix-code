//! The person's other machines, as the relay knows them (`docs/link.md`): every machine of the
//! same Localix Account that holds a link now (`_ai.localix/machines/list`), and the pairing of
//! one by the code `localixd devices add` showed on it (`_ai.localix/machines/pair`). A paired
//! machine's key is pinned on this one, so a later connection to it (`localixd acp --machine`)
//! is end-to-end encrypted to that key; the relay carries frames it cannot read.

use serde::{Deserialize, Serialize};

use crate::time::Timestamp;
use crate::wire::{Meta, present, text};

fn machine_id(text: &str) -> Option<&str> {
    let digit = |byte: &u8| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte);
    (text.len() == 32 && text.as_bytes().iter().all(digit)).then_some(text)
}

text!(
    /// A machine's device id: the first 16 bytes of SHA-256 of its Ed25519 device key, as 32
    /// lower-case hex characters.
    MachineId,
    "a machine's device id (32 lower-case hex characters)",
    machine_id
);

/// One machine of the account that holds a link now, as it said itself to the relay.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct AccountMachine {
    /// Its device id.
    pub device: MachineId,
    /// Its name, as a person would say it.
    pub name: String,
    /// Its network host name.
    pub hostname: String,
    /// The version of its daemon.
    pub version: String,
    /// Since when its link has been up, when the relay said.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub since: Option<Timestamp>,
    /// Whether this daemon has paired it: its key is pinned here, so it can be connected to.
    pub paired: bool,
}

/// `_ai.localix/machines/list`'s result: the account's machines online, this one left out.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct MachinesListResult {
    /// The machines, in the relay's order.
    pub machines: Vec<AccountMachine>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/machines/pair`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct MachinesPairParams {
    /// The machine to pair.
    pub device: MachineId,
    /// The code `localixd devices add` showed on it.
    pub code: String,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/machines/pair`'s result: the machine paired, and its key's fingerprint, the one
/// `localixd identity` prints on it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct MachinesPairResult {
    /// The machine.
    pub device: MachineId,
    /// Its key's fingerprint, `XXXX-XXXX-XXXX-XXXX`.
    pub fingerprint: String,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(
    AccountMachine,
    MachinesListResult,
    MachinesPairParams,
    MachinesPairResult,
);
