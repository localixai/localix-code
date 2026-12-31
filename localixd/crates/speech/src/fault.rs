//! Why nothing is said.

/// Why a text cannot be spoken. It names a file or a step of a net, never a word of the text (S7).
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("{0}")]
pub struct Unspoken(String);

impl From<String> for Unspoken {
    fn from(why: String) -> Self {
        Self(why)
    }
}

impl From<&str> for Unspoken {
    fn from(why: &str) -> Self {
        Self(why.to_owned())
    }
}

impl From<localixd_nets::wire::Torn> for Unspoken {
    fn from(why: localixd_nets::wire::Torn) -> Self {
        Self(why.to_string())
    }
}

impl Unspoken {
    /// The same, said of `what`.
    pub(crate) fn of(self, what: &str) -> Self {
        Self(format!("{what}: {}", self.0))
    }
}
