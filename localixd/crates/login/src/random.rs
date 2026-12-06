//! The randomness a login draws, as a value the caller gives (P1: this crate reads no system
//! source itself). One draw of 32 bytes from the system's source (through e2e's, the one keys are
//! made from) seeds a generator that expands it by SHA-256 in counter mode: each 32-byte block is
//! `SHA-256(seed || counter)` over a fixed-length input, so blocks are independent and none
//! reveals the seed. A fixed seed makes a login repeat exactly, which only a test or a recording
//! (`tests/serenity.rs`) passes.

use opaque_ke::rand::{CryptoRng, Error, RngCore};
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

use crate::error::LoginError;

/// Bytes of a seed and of each block.
pub const SEED_BYTES: usize = 32;

/// A generator for one login or one password file, from one seed.
pub struct Random {
    seed: Zeroizing<[u8; SEED_BYTES]>,
    counter: u64,
    block: Zeroizing<[u8; SEED_BYTES]>,
    left: usize,
}

impl Random {
    /// A generator seeded from the system's random source.
    ///
    /// # Errors
    /// [`LoginError::Random`] when the system gives no randomness.
    pub fn from_system() -> Result<Self, LoginError> {
        let mut seed = Zeroizing::new([0; SEED_BYTES]);
        localixd_e2e::random(&mut seed[..]).map_err(LoginError::Random)?;
        Ok(Self::from_seed(*seed))
    }

    /// A generator from a seed the caller chose: every draw repeats with it. Only a test or a
    /// recording passes one; the daemon takes [`Random::from_system`].
    #[must_use]
    pub fn from_seed(seed: [u8; SEED_BYTES]) -> Self {
        Self {
            seed: Zeroizing::new(seed),
            counter: 0,
            block: Zeroizing::new([0; SEED_BYTES]),
            left: 0,
        }
    }

    /// The next block, `SHA-256(seed || counter)`.
    fn refill(&mut self) {
        let block = Sha256::new()
            .chain_update(&self.seed[..])
            .chain_update(self.counter.to_be_bytes())
            .finalize();
        self.block.copy_from_slice(&block);
        self.counter = self.counter.wrapping_add(1);
        self.left = SEED_BYTES;
    }
}

impl RngCore for Random {
    fn next_u32(&mut self) -> u32 {
        let mut bytes = [0; 4];
        self.fill_bytes(&mut bytes);
        u32::from_le_bytes(bytes)
    }

    fn next_u64(&mut self) -> u64 {
        let mut bytes = [0; 8];
        self.fill_bytes(&mut bytes);
        u64::from_le_bytes(bytes)
    }

    fn fill_bytes(&mut self, dest: &mut [u8]) {
        let mut filled = 0;
        while filled < dest.len() {
            if self.left == 0 {
                self.refill();
            }
            let take = self.left.min(dest.len() - filled);
            let from = SEED_BYTES - self.left;
            dest[filled..filled + take].copy_from_slice(&self.block[from..from + take]);
            self.left -= take;
            filled += take;
        }
    }

    fn try_fill_bytes(&mut self, dest: &mut [u8]) -> Result<(), Error> {
        self.fill_bytes(dest);
        Ok(())
    }
}

/// Its blocks are a hash of a secret seed: what opaque-ke asks of a source of nonces and keys.
impl CryptoRng for Random {}

impl std::fmt::Debug for Random {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Random").finish_non_exhaustive()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_seed_repeats_and_draws_of_any_size_read_one_stream() {
        let (mut a, mut b) = (Random::from_seed([7; 32]), Random::from_seed([7; 32]));
        let mut whole = [0; 100];
        a.fill_bytes(&mut whole);
        let mut parts = [0; 100];
        let (head, tail) = parts.split_at_mut(33);
        b.fill_bytes(head);
        b.fill_bytes(tail);
        assert_eq!(whole, parts);
        let first: [u8; 32] = Sha256::new()
            .chain_update([7; 32])
            .chain_update(0_u64.to_be_bytes())
            .finalize()
            .into();
        assert_eq!(whole[..32], first);
    }

    #[test]
    fn other_seeds_differ() {
        let (mut a, mut b) = (Random::from_seed([1; 32]), Random::from_seed([2; 32]));
        assert_ne!(a.next_u64(), b.next_u64());
    }
}
