//! Why nothing is said.

/// Why a text cannot be spoken. It names a file or a step of a net, never a word of the text (S7): what fails while a text is
/// computed is said in words that were written here, for every number it is given, and every shape, may be made of the text.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("{0}")]
pub struct Unspoken(String);

impl From<&'static str> for Unspoken {
    fn from(why: &'static str) -> Self {
        Self(why.to_owned())
    }
}

impl From<localixd_nets::wire::Torn> for Unspoken {
    fn from(why: localixd_nets::wire::Torn) -> Self {
        Self(why.to_string())
    }
}

impl Unspoken {
    /// Of what was read before any text, or of where work stopped.
    pub(crate) const fn read(why: String) -> Self {
        Self(why)
    }

    /// The same, said of `what`.
    pub(crate) fn of(self, what: &str) -> Self {
        Self(format!("{what}: {}", self.0))
    }
}
