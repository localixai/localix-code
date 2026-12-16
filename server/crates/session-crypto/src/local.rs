//! The clock, randomness and digests behind the use cases' ports: the one place the service
//! reads time or the operating system's random source.

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use session_application::{Clock, Digests, Randomness};
use session_domain::{SessionId, Timestamp};
use sha2::{Digest as _, Sha256};
use std::time::{SystemTime, UNIX_EPOCH};

/// Now, from the operating system.
#[derive(Clone, Copy, Debug, Default)]
pub struct SystemClock;

impl Clock for SystemClock {
    #[expect(
        clippy::disallowed_methods,
        reason = "the clock adapter is the one that reads time"
    )]
    fn now(&self) -> Timestamp {
        let since = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default();
        Timestamp::from_secs(since.as_secs())
    }
}

/// `n` random bytes from the operating system.
pub(crate) fn random_bytes(n: usize) -> Vec<u8> {
    let mut bytes = vec![0u8; n];
    // The source does not fail on the systems the service runs on once the process started; were
    // it to, an all-zero value would be a guessable cookie, so the process stops instead.
    if let Err(error) = getrandom::fill(&mut bytes) {
        no_entropy(error);
    }
    bytes
}

#[expect(
    clippy::panic,
    reason = "a service with no random source would hand out guessable cookies"
)]
fn no_entropy(error: getrandom::Error) -> ! {
    panic!("the operating system's random source failed: {error}")
}

/// Randomness from the operating system.
#[derive(Clone, Copy, Debug, Default)]
pub struct OsRandomness;

impl Randomness for OsRandomness {
    fn token(&self, bytes: usize) -> String {
        URL_SAFE_NO_PAD.encode(random_bytes(bytes))
    }

    fn session_id(&self) -> SessionId {
        let mut id = [0u8; 16];
        id.iter_mut()
            .zip(random_bytes(16))
            .for_each(|(slot, b)| *slot = b);
        SessionId::from_bytes(id)
    }
}

/// SHA-256.
#[derive(Clone, Copy, Debug, Default)]
pub struct Sha256Digests;

impl Digests for Sha256Digests {
    fn digest(&self, secret: &str) -> [u8; 32] {
        Sha256::digest(secret.as_bytes()).into()
    }

    fn s256(&self, text: &str) -> String {
        URL_SAFE_NO_PAD.encode(Sha256::digest(text.as_bytes()))
    }
}

#[cfg(test)]
#[path = "local_tests.rs"]
mod tests;
