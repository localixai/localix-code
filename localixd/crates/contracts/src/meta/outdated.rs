//! `ai.localix/outdated`: on the `initialize` result an `acp` carries from a `serve` older than
//! itself that it did not replace. Such a `serve` was started from another file before an update
//! and still holds the folder; `acp` ends one only when it says it holds no turn and no terminal,
//! since ending it ends what runs there. This says to the client which `serve` answered, which
//! `acp` found it older, and whether it was idle, so a person can choose to restart it
//! (`localixd stop`, then the client starts `acp` again). Absent when the `serve` is current.

use serde::{Deserialize, Serialize};

use crate::wire::{Open, Variant, present};

/// Whether the kept `serve` holds work that ending it would end.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OutdatedIdle {
    /// It said it holds no turn and no running terminal (kept for another reason: its pid was
    /// unknown, or it could not be stopped).
    Yes,
    /// It holds a turn running or waiting, or a terminal whose program runs.
    No,
    /// It could not say: a release before those lists, or no answer in time.
    Unknown,
}

impl Variant for OutdatedIdle {}

/// `ai.localix/outdated`: the older `serve` an `acp` carried on with.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct OutdatedMeta {
    /// The version the `serve` said; absent when it said none.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub serve_version: Option<String>,
    /// The version of the `acp` that found it older.
    pub acp_version: String,
    /// Whether it was idle.
    pub idle: Open<OutdatedIdle>,
}

crate::wire::objects!(OutdatedMeta);
