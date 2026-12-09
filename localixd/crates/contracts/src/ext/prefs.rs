//! The person's settings ("prefs"): one map of keys to JSON values kept by the daemon, so every
//! client of the machine (the app, an editor, a phone, a browser) reads the same settings and is
//! told when another changes one (D5).
//!
//! The daemon stores keys and never reads a value: each client owns the schema of the keys it
//! uses. Some keys are shared by every client (`chat.enter-sends`), some belong to one product,
//! whose name is then the key's first segment (`desktop.theme`, `vscode.location`). What the
//! daemon holds a key and a value to is only what keeps the map bounded (S6): a key's form and
//! length, here, and a value's size and the number of keys, which the core checks.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::wire::{Meta, present, text};

/// The most keys the daemon keeps. A key past it is refused, never another dropped: a person's
/// setting goes only by a client's word.
pub const PREFS_MAX: usize = 256;

/// The longest a key is, in bytes (a key is ASCII, so in characters too).
pub const PREF_KEY_MAX: usize = 64;

/// The most bytes a value's JSON text holds, as the daemon writes it (compact).
pub const PREF_VALUE_MAX: usize = 16 * 1024;

/// Whether `text` is a key: segments joined by `.`, each a lowercase letter and then lowercase
/// letters, digits and `-` (`^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$`), at most [`PREF_KEY_MAX`]
/// bytes.
fn pref_key(text: &str) -> Option<&str> {
    let segment = |part: &str| {
        part.as_bytes().split_first().is_some_and(|(first, rest)| {
            first.is_ascii_lowercase()
                && rest
                    .iter()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || *byte == b'-')
        })
    };
    (text.len() <= PREF_KEY_MAX && text.split('.').all(segment)).then_some(text)
}

text!(
    /// A setting's key: dot-separated segments of `a-z`, `0-9` and `-`, each starting with a
    /// letter, at most 64 bytes; the first segment may name the product that owns it.
    PrefKey,
    "a pref key (segments of a-z, 0-9 and -, each starting with a letter, joined by dots; at most \
     64 bytes)",
    pref_key
);

/// Every setting kept, by key: each value as a client gave it, never read by the daemon.
pub type Prefs = BTreeMap<PrefKey, Value>;

/// `_ai.localix/prefs/get`'s and `_ai.localix/prefs/set`'s result: every setting after the call.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct PrefsResult {
    /// Every key kept, with its value.
    pub prefs: Prefs,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/prefs/set`'s params: one key given a value, or taken away with `null`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct PrefsSetParams {
    /// The key.
    pub key: PrefKey,
    /// Its value, any JSON; `null` removes the key. Always given, so a removal is said.
    pub value: Value,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/prefs/changed`: every setting after a change.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct PrefsChanged {
    /// Every key kept, with its value.
    pub prefs: Prefs,
}

crate::wire::objects!(PrefsResult, PrefsSetParams, PrefsChanged);

#[cfg(test)]
mod tests {
    use super::*;

    fn key(text: &str) -> bool {
        PrefKey::try_from(text.to_owned()).is_ok()
    }

    #[test]
    fn a_key_is_dotted_lowercase_segments_of_at_most_64_bytes() {
        for good in [
            "a",
            "chat.enter-sends",
            "desktop.theme",
            "a1.b-2.c",
            &"a".repeat(64),
        ] {
            assert!(key(good), "{good}");
        }
        for bad in [
            "",
            "A",
            "1a",
            "-a",
            "a.",
            ".a",
            "a..b",
            "a.1b",
            "a_b",
            "a b",
            "é",
            &"a".repeat(65),
        ] {
            assert!(!key(bad), "{bad}");
        }
    }
}
