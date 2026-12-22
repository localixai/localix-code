//! The pieces every shape of the wire is built from, each taking exactly what the contract takes
//! (`tests/fixtures/ai.localix.schema.json`), so a value that parses is valid and a value the
//! contract refuses does not parse (api-parse-dont-validate). `tests/schema.rs` holds each to the
//! exported JSON Schema.

use serde::{Deserialize, Deserializer};

/// ACP's `_meta`: an open object, extension space on every message.
pub type Meta = serde_json::Map<String, serde_json::Value>;

/// The largest whole number a JavaScript number holds exactly (`Number.MAX_SAFE_INTEGER`): the
/// bound of every whole number of the wire, so a reader in the browser never rounds one.
pub const MAX_SAFE: u64 = 9_007_199_254_740_991;

/// Why a value from the wire is not what its field takes.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("not {what}: {value}")]
pub struct WireError {
    /// What the field takes, in words (`"a cursor"`).
    pub what: &'static str,
    /// The value refused, as it was given.
    pub value: String,
}

impl WireError {
    pub(crate) fn new(what: &'static str, value: &impl std::fmt::Display) -> Self {
        Self {
            what,
            value: value.to_string(),
        }
    }
}

/// A text the wire carries that only some strings are: parsed once by `$check`, which answers the
/// text to keep (trimmed where the contract trims) or `None`.
macro_rules! text {
    ($(#[$doc:meta])* $name:ident, $what:literal, $check:expr) => {
        $(#[$doc])*
        #[derive(
            Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, serde::Serialize, serde::Deserialize,
        )]
        #[serde(try_from = "String", into = "String")]
        pub struct $name(String);

        impl $name {
            /// The text as the wire carries it.
            #[must_use]
            pub fn as_str(&self) -> &str {
                &self.0
            }
        }

        impl TryFrom<String> for $name {
            type Error = $crate::wire::WireError;

            fn try_from(text: String) -> Result<Self, Self::Error> {
                let check: fn(&str) -> Option<&str> = $check;
                match check(&text) {
                    Some(kept) if kept.len() == text.len() => Ok(Self(text)),
                    Some(kept) => Ok(Self(kept.to_owned())),
                    None => Err($crate::wire::WireError::new($what, &format!("{text:?}"))),
                }
            }
        }

        impl From<$name> for String {
            fn from(value: $name) -> Self {
                value.0
            }
        }

        impl std::fmt::Display for $name {
            fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str(&self.0)
            }
        }
    };
}
pub(crate) use text;

/// A text that is any string: a newtype only so that one id is never taken for another.
macro_rules! opaque {
    ($(#[$doc:meta])* $name:ident) => {
        $(#[$doc])*
        #[derive(
            Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, serde::Serialize, serde::Deserialize,
        )]
        #[serde(transparent)]
        pub struct $name(String);

        impl $name {
            /// Wraps a text the daemon made or was given.
            #[must_use]
            pub fn new(text: String) -> Self {
                Self(text)
            }

            /// The text as the wire carries it.
            #[must_use]
            pub fn as_str(&self) -> &str {
                &self.0
            }
        }
    };
}
pub(crate) use opaque;

pub mod base64;
pub mod hex;
mod number;
pub(crate) mod object;
mod open;

pub use base64::Base64;
pub use number::{Count, False, NonNegative, Percent, SafeInt, Signed, True, Whole};
pub(crate) use object::objects;
pub use open::{Open, OpenKind, Tagged, Unknown, UnknownKind, Variant};

/// How many characters a text has, as JSON Schema's `maxLength` counts them (code points).
pub(crate) fn chars_within(text: &str, min: usize, max: usize) -> bool {
    let count = text.chars().count();
    (min..=max).contains(&count)
}

/// `bytes` bytes as lower-case hex.
pub(crate) fn lower_hex(text: &str, bytes: usize) -> Option<&str> {
    let digit = |byte: &u8| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte);
    (text.len() == bytes * 2 && text.as_bytes().iter().all(digit)).then_some(text)
}

/// A text of at least one character.
pub(crate) fn non_empty(text: &str) -> Option<&str> {
    (!text.is_empty()).then_some(text)
}

text!(
    /// A text of at least one character: a plugin's id, a profile a device row names.
    NonEmpty,
    "a non-empty text",
    non_empty
);

/// An optional field that, when present, must hold a value (the schema refuses `null`), unlike
/// serde's own `Option`, which reads `null` as absent. Used with `#[serde(default)]`, which covers
/// the field's absence.
///
/// # Errors
/// What the value's own type refuses, `null` included.
pub(crate) fn present<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    T::deserialize(deserializer).map(Some)
}

/// An optional list that, when present, holds 1 to `most` items, which `what` names in the refusal.
///
/// # Errors
/// What an item's own type refuses, and an empty list or one past `most`.
pub(crate) fn some_of<'de, D, T>(
    deserializer: D,
    most: usize,
    what: &str,
) -> Result<Option<Vec<T>>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    let items = Vec::<T>::deserialize(deserializer)?;
    if (1..=most).contains(&items.len()) {
        Ok(Some(items))
    } else {
        Err(serde::de::Error::custom(format_args!("1 to {most} {what}")))
    }
}

/// A field that must be there and may be `null`, unlike serde's own `Option`, which reads a missing
/// field as `None`.
///
/// # Errors
/// What the value's own type refuses.
pub(crate) fn nullable<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use crate::ext::git::GitPathsParams;
    use crate::ext::work::{WorkEntry, WorkSinceResult, WorkUpdateParams};

    /// What a shape says of `field` given as an empty list.
    fn said<T: serde::de::DeserializeOwned + std::fmt::Debug>(field: &str) -> String {
        let shape = serde_json::from_value::<T>(json!({ field: [] }));
        shape.unwrap_err().to_string()
    }

    #[test]
    fn a_list_with_nothing_in_it_is_refused_saying_how_much_it_takes() {
        assert_eq!(said::<WorkSinceResult>("deleted"), "1 to 1000 tasks");
        assert_eq!(said::<WorkSinceResult>("projects"), "1 to 1000 projects");
        assert_eq!(said::<WorkEntry>("steps"), "1 to 50 steps");
        assert_eq!(said::<WorkEntry>("resources"), "1 to 32 links");
        assert_eq!(said::<WorkUpdateParams>("addResources"), "1 to 32 links");
        assert_eq!(said::<GitPathsParams>("paths"), "1 to 1000 paths");
    }
}
