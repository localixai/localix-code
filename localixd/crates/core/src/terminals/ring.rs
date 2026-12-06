//! A terminal's kept output: its last bytes in a bounded ring (S6), each byte numbered by its
//! place in everything the terminal wrote (its `seq`), so a client attaching later, or again,
//! reads from its cursor what is still kept and is told when some of it is not.

use std::collections::VecDeque;

/// The bytes kept of a terminal's output.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ring {
    bytes: VecDeque<u8>,
    /// The `seq` of the first byte kept.
    start: u64,
    /// The most bytes kept.
    cap: usize,
}

/// What a reader from a cursor gets: where its bytes start, whether bytes it asked for are gone,
/// and the bytes (in two parts, as the ring holds them).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Since<'a> {
    /// The `seq` of the first byte given.
    pub from: u64,
    /// Whether bytes from the cursor asked for are no longer kept.
    pub truncated: bool,
    /// The bytes, the first part.
    pub head: &'a [u8],
    /// The bytes, the rest.
    pub tail: &'a [u8],
}

impl Ring {
    /// An empty ring keeping at most `cap` bytes.
    #[must_use]
    pub fn new(cap: usize) -> Self {
        Self {
            bytes: VecDeque::new(),
            start: 0,
            cap,
        }
    }

    /// The `seq` the next byte written will have.
    #[must_use]
    pub fn end(&self) -> u64 {
        self.start.saturating_add(len_u64(self.bytes.len()))
    }

    /// The `seq` of the first byte kept.
    #[must_use]
    pub const fn start(&self) -> u64 {
        self.start
    }

    /// Keeps `bytes` after the others, the oldest let go past the cap; answers the `seq` of the
    /// first of them.
    pub fn push(&mut self, bytes: &[u8]) -> u64 {
        let first = self.end();
        let kept = bytes.len().min(self.cap);
        let skipped = bytes.len().saturating_sub(kept);
        let over = (self.bytes.len().saturating_add(kept)).saturating_sub(self.cap);
        if over >= self.bytes.len() {
            self.start = first.saturating_add(len_u64(skipped));
            self.bytes.clear();
        } else {
            self.bytes.drain(..over);
            self.start = self.start.saturating_add(len_u64(over));
        }
        self.bytes
            .extend(bytes.get(skipped..).unwrap_or_default().iter().copied());
        first
    }

    /// The kept bytes from `cursor` (none: from the first ever written). A cursor past the end
    /// reads nothing from the end.
    #[must_use]
    pub fn since(&self, cursor: Option<u64>) -> Since<'_> {
        let asked = cursor.unwrap_or(0);
        let from = asked.clamp(self.start, self.end());
        let skip = usize::try_from(from.saturating_sub(self.start)).unwrap_or(usize::MAX);
        let (first, second) = self.bytes.as_slices();
        let (head, tail) = if skip <= first.len() {
            (first.get(skip..).unwrap_or_default(), second)
        } else {
            let rest = skip.saturating_sub(first.len());
            (&[][..], second.get(rest..).unwrap_or_default())
        };
        Since {
            from,
            truncated: asked < self.start,
            head,
            tail,
        }
    }
}

/// A length as a `seq` distance.
fn len_u64(len: usize) -> u64 {
    u64::try_from(len).unwrap_or(u64::MAX)
}

#[cfg(test)]
mod tests {
    use proptest::prelude::*;

    use super::Ring;

    proptest! {
        #![proptest_config(ProptestConfig {
            rng_seed: proptest::test_runner::RngSeed::Fixed(32),
            ..ProptestConfig::default()
        })]

        /// The ring against its model, every byte ever written in a vector: it keeps the last
        /// `cap` of them, numbered by their place, and reads from any cursor what the model
        /// still holds (V1).
        #[test]
        fn the_ring_keeps_the_last_bytes_by_their_place(
            cap in 1_usize..64,
            writes in proptest::collection::vec(proptest::collection::vec(any::<u8>(), 0..80), 0..20),
            cursor in proptest::option::of(0_u64..2000),
        ) {
            let mut ring = Ring::new(cap);
            let mut model: Vec<u8> = Vec::new();
            for write in &writes {
                let first = ring.push(write);
                prop_assert_eq!(first, u64::try_from(model.len()).unwrap());
                model.extend(write);
            }
            let total = u64::try_from(model.len()).unwrap();
            let start = total.saturating_sub(u64::try_from(cap).unwrap());
            prop_assert_eq!(ring.end(), total);
            prop_assert_eq!(ring.start(), start);
            let since = ring.since(cursor);
            let asked = cursor.unwrap_or(0);
            let from = asked.clamp(start, total);
            prop_assert_eq!(since.from, from);
            prop_assert_eq!(since.truncated, asked < start);
            let read: Vec<u8> = since.head.iter().chain(since.tail).copied().collect();
            prop_assert_eq!(read, model[usize::try_from(from).unwrap()..].to_vec());
        }
    }
}
