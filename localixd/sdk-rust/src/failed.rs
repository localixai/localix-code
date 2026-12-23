//! Why something asked of localixd came to nothing, in words a person can be shown.

use std::fmt;

use serde_json::Value;

use crate::handshake::Unfit;
use crate::protocol::{Error, Failure};

/// ACP's error for a session that is not there.
const NOT_FOUND: i64 = -32_002;

/// Why a request came to nothing.
#[derive(Clone, Debug, PartialEq)]
pub enum Failed {
    /// The connection is over.
    Closed,
    /// localixd refused.
    Refused {
        /// What was asked.
        method: &'static str,
        /// Why.
        error: Error,
    },
    /// It answered with what the protocol does not allow.
    Unreadable {
        /// What was asked.
        method: &'static str,
        /// What is wrong with the answer.
        why: String,
    },
    /// The params could not be written.
    Unwritten {
        /// What was to be asked.
        method: &'static str,
        /// Why.
        why: String,
    },
}

impl Failed {
    pub(crate) fn of(method: &'static str, why: Failure) -> Self {
        match why {
            Failure::Refused(error) => Self::Refused { method, error },
            Failure::Unreadable(why) => Self::Unreadable { method, why },
            Failure::GivenUp | Failure::Closed => Self::Closed,
        }
    }

    /// Whether what was asked about is not there: a session that was deleted.
    #[must_use]
    pub fn is_gone(&self) -> bool {
        matches!(self, Self::Refused { error, .. } if error.code == NOT_FOUND)
    }
}

impl fmt::Display for Failed {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Closed => f.write_str("the connection to localixd is over"),
            Self::Refused { method, error } => {
                let why = reason(&error.message, error.data.as_ref());
                write!(f, "{method}: {why}")
            }
            Self::Unreadable { method, why } => {
                write!(f, "{method}: the answer cannot be read: {why}")
            }
            Self::Unwritten { method, why } => write!(f, "{method}: {why}"),
        }
    }
}

impl std::error::Error for Failed {}

/// Why there is no connection.
#[derive(Clone, Debug, PartialEq)]
pub enum ConnectError {
    /// The greeting came to nothing.
    Failed(Failed),
    /// What answered is not one this SDK can go on with.
    Unfit(Unfit),
    /// The program could not be run, or ended before it answered: why, in its own words where it
    /// had any.
    NotStarted(String),
}

impl fmt::Display for ConnectError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Failed(why) => why.fmt(f),
            Self::Unfit(why) => why.fmt(f),
            Self::NotStarted(why) => f.write_str(why),
        }
    }
}

impl std::error::Error for ConnectError {}

impl From<Failed> for ConnectError {
    fn from(why: Failed) -> Self {
        Self::Failed(why)
    }
}

/// What an error says. The message may name only its kind, and the rest stand beside it: a text, or
/// an object with a `reason`.
pub(crate) fn reason(message: &str, data: Option<&Value>) -> String {
    let told = data.and_then(|d| d.as_str().or_else(|| d.get("reason")?.as_str()));
    match (message, told.unwrap_or_default()) {
        ("", "") => "it did not say why".to_owned(),
        (one, "") | ("", one) => one.to_owned(),
        (message, more) => format!("{message}: {more}"),
    }
}
