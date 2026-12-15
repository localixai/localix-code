//! Reading and writing the log's bytes: fixed fields, big-endian numbers and `b(x)`, a field
//! after its length in two bytes, big-endian. The reader takes exactly what it is asked for and
//! says when bytes are missing; whether bytes are left over is the caller's question.

use alloc::vec::Vec;

/// What is left of a byte string to read.
pub(crate) struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    /// A reader at the start of `bytes`.
    pub(crate) const fn new(bytes: &'a [u8]) -> Self {
        Self(bytes)
    }

    /// The next `N` bytes.
    pub(crate) fn array<const N: usize>(&mut self) -> Option<[u8; N]> {
        let (head, rest) = self.0.split_first_chunk::<N>()?;
        self.0 = rest;
        Some(*head)
    }

    /// The next byte.
    pub(crate) fn byte(&mut self) -> Option<u8> {
        self.array::<1>().map(|[b]| b)
    }

    /// The next eight bytes as a big-endian number.
    pub(crate) fn u64(&mut self) -> Option<u64> {
        self.array::<8>().map(u64::from_be_bytes)
    }

    /// The next `b(x)`: its `x`.
    pub(crate) fn prefixed(&mut self) -> Option<&'a [u8]> {
        let length = u16::from_be_bytes(self.array::<2>()?);
        let (head, rest) = self.0.split_at_checked(usize::from(length))?;
        self.0 = rest;
        Some(head)
    }

    /// Whether everything was read.
    pub(crate) const fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

/// Appends `b(bytes)`. Every field the log writes is far under 64 KiB (its texts are at most 64
/// bytes and a whole entry at most 1 KiB), so the length always fits two bytes.
pub(crate) fn put_prefixed(out: &mut Vec<u8>, bytes: &[u8]) {
    let length = u16::try_from(bytes.len()).unwrap_or(u16::MAX);
    out.extend_from_slice(&length.to_be_bytes());
    out.extend_from_slice(bytes);
}
