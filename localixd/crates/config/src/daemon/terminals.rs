//! `[terminals]` of `daemon.toml`: how many terminals may be open at once and how much history
//! each keeps above its screen, each bounded (S6) and, absent, the daemon's own.

use localixd_harness::text::{TextError, present};
use serde::{Deserialize, Serialize};

/// A whole number from `MIN` to `MAX`, both in: one of the table's limits.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "u32", into = "u32")]
pub struct Within<const MIN: u32, const MAX: u32>(u32);

impl<const MIN: u32, const MAX: u32> TryFrom<u32> for Within<MIN, MAX> {
    type Error = TextError;

    fn try_from(n: u32) -> Result<Self, Self::Error> {
        if (MIN..=MAX).contains(&n) {
            Ok(Self(n))
        } else {
            Err(TextError {
                what: "a whole number within the key's bounds (docs/running.md)",
                value: n.to_string(),
            })
        }
    }
}

impl<const MIN: u32, const MAX: u32> From<Within<MIN, MAX>> for u32 {
    fn from(n: Within<MIN, MAX>) -> Self {
        n.0
    }
}

/// `[terminals]`: the terminals the daemon keeps.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Terminals {
    /// How many may run at once, 1 to 256; absent, 16; one whose program ended holds no place.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub open: Option<Within<1, 256>>,
    /// The most rows of history each keeps above its screen, 100 to 1,000,000; absent, 10,000.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub history_lines: Option<Within<100, 1_000_000>>,
    /// The most mebibytes that history takes, 1 to 1024, whichever limit comes first; absent, 16.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub history_mib: Option<Within<1, 1024>>,
}

impl Terminals {
    /// Whether it says nothing: then it is not written.
    #[must_use]
    pub const fn is_empty(&self) -> bool {
        self.open.is_none() && self.history_lines.is_none() && self.history_mib.is_none()
    }
}
