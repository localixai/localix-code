//! Values a newer daemon may add to. Every string enum and tagged union a client receives is
//! open, by ACP v2's rule for enum and tagged-union variants ("Extensibility"): a value this build
//! does not know is read, kept as it came and written back the same, so typed reading of a newer
//! daemon never fails (D3). [`Open`] holds a string enum, [`OpenKind`] a union tagged by a field.
//!
//! The daemon itself only builds `Known`: the fallback is what a client reads, never what the core
//! says, so the core's kinds stay closed (P3); where it reads back state it set, a value it does
//! not know is the safe meaning (a harness state it does not know starts nothing). What a client sends stays closed: request params take the plain type, and a value it
//! does not know is refused with `-32602` ("forward compatibility does not make request
//! parameters permissive").

use serde::de::{DeserializeOwned, Error as _, IntoDeserializer};
use serde::{Deserialize, Deserializer, Serialize, Serializer};

use super::Meta;

/// A closed string enum of the contract, which [`Open`] reads: unit variants only, each one name.
pub trait Variant: Serialize + DeserializeOwned {}

/// A string enum as a client receives it: a value this build knows, or one a newer daemon sent.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Open<T> {
    /// A value this build knows.
    Known(T),
    /// A value this build does not know; a client shows it as it came, or as the field documents.
    Unknown(Unknown),
}

/// A value of an open enum this build does not know, as it came. Made only by reading, so it
/// never holds a value this build knows: `Open::Unknown("ready")` cannot be built.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Unknown(String);

impl Unknown {
    /// The value as the wire carried it.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl<T> Open<T> {
    /// The value, when this build knows it.
    #[must_use]
    pub const fn known(&self) -> Option<&T> {
        match self {
            Self::Known(value) => Some(value),
            Self::Unknown(_) => None,
        }
    }
}

impl<T: Copy> Open<T> {
    /// The value, when this build knows it, by copy.
    #[must_use]
    pub const fn get(&self) -> Option<T> {
        match self {
            Self::Known(value) => Some(*value),
            Self::Unknown(_) => None,
        }
    }
}

impl<T> From<T> for Open<T> {
    fn from(value: T) -> Self {
        Self::Known(value)
    }
}

impl<T: PartialEq> PartialEq<T> for Open<T> {
    fn eq(&self, other: &T) -> bool {
        self.known() == Some(other)
    }
}

impl<T: Variant> Serialize for Open<T> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Known(value) => value.serialize(serializer),
            Self::Unknown(Unknown(text)) => serializer.serialize_str(text),
        }
    }
}

impl<'de, T: Variant> Deserialize<'de> for Open<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let text = String::deserialize(deserializer)?;
        // A unit-only enum read from a string refuses only a name it has no variant for.
        let named: Result<T, serde::de::value::Error> =
            T::deserialize(text.as_str().into_deserializer());
        Ok(named.map_or_else(|_| Self::Unknown(Unknown(text)), Self::Known))
    }
}

/// A union tagged by one field, which [`OpenKind`] reads: the tag's name and every kind it knows.
pub trait Tagged: Serialize + DeserializeOwned {
    /// The field that names the kind.
    const TAG: &'static str;
    /// Every kind this build knows, as the wire names them.
    const KINDS: &'static [&'static str];
}

/// A tagged union as a client receives it: a kind this build knows, read whole and refused when
/// it is not its shape (a known kind never falls through), or a kind a newer daemon sent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OpenKind<T> {
    /// A kind this build knows.
    Known(T),
    /// A kind this build does not know, with the whole object as it came.
    Unknown(UnknownKind),
}

/// An object of a kind this build does not know, as it came; made only by reading.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnknownKind(Meta);

impl UnknownKind {
    /// The object as the wire carried it, its tag included.
    #[must_use]
    pub const fn fields(&self) -> &Meta {
        &self.0
    }
}

impl<T> From<T> for OpenKind<T> {
    fn from(value: T) -> Self {
        Self::Known(value)
    }
}

impl<T: Tagged> Serialize for OpenKind<T> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Known(value) => value.serialize(serializer),
            Self::Unknown(UnknownKind(fields)) => fields.serialize(serializer),
        }
    }
}

impl<'de, T: Tagged> Deserialize<'de> for OpenKind<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let fields = Meta::deserialize(deserializer)?;
        let Some(serde_json::Value::String(kind)) = fields.get(T::TAG) else {
            return Err(D::Error::custom(format_args!(
                "`{}` is a string naming the kind",
                T::TAG
            )));
        };
        if !T::KINDS.contains(&kind.as_str()) {
            return Ok(Self::Unknown(UnknownKind(fields)));
        }
        T::deserialize(serde_json::Value::Object(fields))
            .map(Self::Known)
            .map_err(D::Error::custom)
    }
}
