//! How a harness's own session files say where a turn run outside the daemon stands, as data in
//! its definition (D1): the lines that begin a turn and the lines that end one, with why. Each
//! line of the file is a JSON object; a mark is the fields it must have (`all`), the ones it must
//! not (`not`), and where the line names its turn (`turn`), if anywhere. A path's key that is a
//! number reads an array at that index; a field matches when its text is one of the values (a
//! `true` or a number by its JSON text). Nothing here is run: a line matches or it does not.

use localixd_contracts::meta::TurnStop;
use serde::{Deserialize, Serialize};

use crate::rules::{Bounded, FieldPath, Match};
use crate::text::present;

/// The lines that begin a turn.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TurnBegan {
    /// Every field it has: 1 to 6.
    pub all: Bounded<Match, 1, 6>,
    /// A field it must not have: 1 to 6 when given.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub not: Option<Bounded<Match, 1, 6>>,
    /// Where the line names its turn.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub turn: Option<FieldPath>,
}

/// The lines that end a turn, and why it ended.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TurnEnded {
    /// Every field it has: 1 to 6.
    pub all: Bounded<Match, 1, 6>,
    /// A field it must not have: 1 to 6 when given.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub not: Option<Bounded<Match, 1, 6>>,
    /// Where the line names its turn.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub turn: Option<FieldPath>,
    /// Why the turn ended.
    pub stop: TurnStop,
}

/// A harness's turn marks (`turns` of its definition): an end is looked for before a beginning,
/// so a line that is both (a person's interruption written as theirs) ends the turn. When
/// `activity` is given, the last line in the session file carrying a valid ISO 8601 timestamp at
/// that path sets the session's `updatedAt` in the list, overriding file modification time when
/// metadata writes carry no timestamp.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TurnMarks {
    /// What begins one: 1 to 8.
    pub began: Bounded<TurnBegan, 1, 8>,
    /// What ends one: 1 to 8.
    pub ended: Bounded<TurnEnded, 1, 8>,
    /// Where a line names the moment of real activity (ISO 8601), when given.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub activity: Option<FieldPath>,
}
