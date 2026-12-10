//! A stream id the relay names on the link, parsed once at the edge (api-parse-dont-validate): it
//! becomes a path segment of the stream's address.

/// Why a text is not a stream id.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("not a stream id")]
pub struct StreamIdError;

/// A stream id the relay may name, `^[A-Za-z0-9_-]{8,128}$`: it becomes a path segment, so
/// nothing else is taken; never `spare`, which is five characters.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct StreamId(String);

impl StreamId {
    /// Takes `text` as a stream id.
    ///
    /// # Errors
    ///
    /// [`StreamIdError`] for a length outside 8..=128 or a character outside `A-Za-z0-9_-`.
    pub fn parse(text: &str) -> Result<Self, StreamIdError> {
        let fits = (8..=128).contains(&text.len())
            && text
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
        if fits {
            Ok(Self(text.to_owned()))
        } else {
            Err(StreamIdError)
        }
    }

    /// The id as the relay wrote it.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stream_ids_are_eight_to_128_safe_characters() {
        assert!(StreamId::parse("client-0001").is_ok());
        assert!(StreamId::parse(&"a".repeat(128)).is_ok());
        for bad in ["spare", "../../etc", "abcdefg", "abc def gh", "ünicode-id"] {
            assert!(StreamId::parse(bad).is_err(), "{bad}");
        }
        assert!(StreamId::parse(&"a".repeat(129)).is_err());
    }
}
