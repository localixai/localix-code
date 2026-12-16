//! The session service's local adapters (docs/SESSION.md): the wall clock, the operating system's
//! randomness, SHA-256, and the sealer that keeps a refresh token encrypted at rest (AES-256-GCM
//! under the service's key, the session's id as associated data, a fresh 96-bit nonce each time).

mod local;
mod seal;

pub use local::{OsRandomness, Sha256Digests, SystemClock};
pub use seal::{KeyError, Seal};
