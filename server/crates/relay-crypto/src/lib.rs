//! The relay's crypto and clock adapters (docs/RELAY.md, "Admission", "Trust log"): Ed25519
//! checked by the strict rules and SHA-256 behind the domain's `Crypto`, random bytes from the
//! operating system, an access token read against the issuer's published keys (RS256 with a known
//! `kid` and no key source of its own, `typ` `at+jwt`), the wall clock, and the relay's own clock,
//! which only goes forward. The binaries take them from here; this is the one place that reads
//! time or the random source.

mod clock;
mod jwt;
mod token;

pub use clock::{MonotonicTicks, SystemClock};
pub use token::{AccessTokenReader, Ed25519Sha256, OsEntropy};
