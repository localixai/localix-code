//! The byte forms an entry is made of (`docs/trust.md`, "Entries"): fixed fields, a big-endian
//! number, and a field with its length (`b(x) = u16be(len) || x`). The reader is strict: a short
//! field, a length past the end or a byte left over is a refusal, never a guess.

use std::fmt;

/// Bytes being written, in the order the entry's form lists them.
#[derive(Default)]
pub(crate) struct Writer(Vec<u8>);

impl Writer {
    /// Bytes as they are, a fixed-size field.
    pub(crate) fn raw(&mut self, bytes: &[u8]) -> &mut Self {
        self.0.extend_from_slice(bytes);
        self
    }

    /// One byte.
    pub(crate) fn byte(&mut self, byte: u8) -> &mut Self {
        self.0.push(byte);
        self
    }

    /// A number as eight big-endian bytes.
    pub(crate) fn number(&mut self, number: u64) -> &mut Self {
        self.0.extend_from_slice(&number.to_be_bytes());
        self
    }

    /// `b(x)`: the length as two big-endian bytes, then the bytes. Every field written this way
    /// is bounded far below 64 KiB (an entry is at most 1 KiB); a longer one is cut to the
    /// bound, which the reader then refuses.
    pub(crate) fn field(&mut self, bytes: &[u8]) -> &mut Self {
        let len = u16::try_from(bytes.len()).unwrap_or(u16::MAX);
        self.0.extend_from_slice(&len.to_be_bytes());
        self.0
            .extend_from_slice(bytes.get(..usize::from(len)).unwrap_or(bytes));
        self
    }

    /// A text as `b(utf8)`.
    pub(crate) fn text(&mut self, text: &Text) -> &mut Self {
        self.field(text.as_str().as_bytes())
    }

    /// The bytes written.
    pub(crate) fn finish(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.0)
    }
}

/// Bytes being read, front to back.
pub(crate) struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    /// A reader of `bytes`.
    pub(crate) const fn new(bytes: &'a [u8]) -> Self {
        Self(bytes)
    }

    /// The next `N` bytes, or `None` when fewer are left.
    pub(crate) fn take<const N: usize>(&mut self) -> Option<[u8; N]> {
        let (head, rest) = self.0.split_first_chunk::<N>()?;
        self.0 = rest;
        Some(*head)
    }

    /// The next byte.
    pub(crate) fn byte(&mut self) -> Option<u8> {
        self.take::<1>().map(|[byte]| byte)
    }

    /// The next eight bytes as a big-endian number.
    pub(crate) fn number(&mut self) -> Option<u64> {
        self.take::<8>().map(u64::from_be_bytes)
    }

    /// The next `b(x)` field's bytes.
    pub(crate) fn field(&mut self) -> Option<&'a [u8]> {
        let len = usize::from(u16::from_be_bytes(self.take::<2>()?));
        let (field, rest) = self.0.split_at_checked(len)?;
        self.0 = rest;
        Some(field)
    }

    /// The next field as a text held to `limit`.
    pub(crate) fn text(&mut self, limit: Limit) -> Option<Text> {
        let field = std::str::from_utf8(self.field()?).ok()?;
        let text = Text::new(field, limit).ok()?;
        (text.as_str() == field).then_some(text)
    }

    /// What is left, which a whole entry must leave empty.
    pub(crate) const fn rest(&self) -> &'a [u8] {
        self.0
    }
}

/// The greatest length in bytes of each kind of text an entry holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Limit {
    /// A device's name, 1 to 64 bytes.
    Name,
    /// A device's platform (`macos`, `linux`, `browser`…), 1 to 16 bytes.
    Platform,
    /// An enrolment key's label, 1 to 64 bytes.
    Label,
}

impl Limit {
    /// The bound in bytes.
    #[must_use]
    pub const fn bytes(self) -> usize {
        match self {
            Self::Name | Self::Label => 64,
            Self::Platform => 16,
        }
    }
}

/// A short text of an entry: trimmed, 1 to its limit's bytes, no control character.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Text(String);

/// Why a text is no entry's text.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum TextError {
    /// Nothing is left once trimmed.
    #[error("empty")]
    Empty,
    /// Longer than its limit.
    #[error("longer than {0} bytes")]
    Long(usize),
    /// A control character.
    #[error("a control character")]
    Control,
}

impl Text {
    /// `text` trimmed and held to `limit`.
    ///
    /// # Errors
    /// [`TextError`] when it is empty, too long or holds a control character.
    pub fn new(text: &str, limit: Limit) -> Result<Self, TextError> {
        let text = text.trim();
        if text.is_empty() {
            return Err(TextError::Empty);
        }
        if text.len() > limit.bytes() {
            return Err(TextError::Long(limit.bytes()));
        }
        if text.chars().any(char::is_control) {
            return Err(TextError::Control);
        }
        Ok(Self(text.to_owned()))
    }

    /// The text.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for Text {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl fmt::Debug for Text {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Debug::fmt(&self.0, f)
    }
}
