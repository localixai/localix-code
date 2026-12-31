//! A file of weights in memory, and how weights lie in it.

use std::sync::Arc;

use memmap2::{Mmap, MmapMut};

/// Why weights cannot be used: what is said of them is not so.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("weights that are not what they are said to be")]
pub struct Unlike;

/// A file held in the system's own memory, which has it back the moment the last of its weights is let go; what is asked of
/// the allocator it may keep for later.
#[derive(Debug, Clone)]
pub struct Held {
    all: Arc<Mmap>,
    /// How many of its bytes are the file's: the system gives no memory of none.
    long: usize,
}

impl Held {
    /// All that `read` gives, which is `long` bytes.
    ///
    /// # Errors
    /// When it cannot be read or is shorter than that.
    pub fn read(mut read: impl std::io::Read, long: usize) -> std::io::Result<Self> {
        let mut held = MmapMut::map_anon(long.max(1))?;
        if let Some(held) = held.get_mut(..long) {
            read.read_exact(held)?;
        }
        let all = Arc::new(held.make_read_only()?);
        Ok(Self { all, long })
    }

    /// Its bytes.
    #[must_use]
    pub fn bytes(&self) -> &[u8] {
        self.all.get(..self.long).unwrap_or_default()
    }
}

/// How weights lie in their file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Lie {
    /// How many rows there are.
    pub rows: usize,
    /// How many weights a row has.
    pub long: usize,
    /// So many of a row share one step; the last few of a row are filled up to as many.
    pub few: usize,
    /// Two weights in a byte, the first in its lower half, each counted from eight below nought; else a byte each.
    pub halves: bool,
}

impl Lie {
    /// The weights of a row as they are written, filled up to whole fews.
    #[must_use]
    pub const fn padded(&self) -> usize {
        self.long.div_ceil(self.few) * self.few
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_of_nothing_has_no_bytes() {
        let bytes = |all: &[u8]| Held::read(all, all.len()).map(|held| held.bytes().to_vec());
        assert_eq!(bytes(&[]).ok(), Some(Vec::new()));
        assert_eq!(bytes(&[7]).ok(), Some(vec![7]));
        assert!(Held::read(&[7][..], 2).is_err());
    }
}
