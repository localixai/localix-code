//! An attempt's secrets, all drawn from the [`Seed`] the shell gives (P1: the machine never
//! reaches for randomness itself, so a simulation replays): its id, PKCE's verifier and
//! challenge (RFC 7636, `S256`), OAuth's `state` (RFC 6749 section 10.12), OpenID Connect's
//! `nonce` and the DPoP key the sign-in's grant is bound to (RFC 9449, `dpop.rs`). Each is SHA-256 over a label and the seed, so no two share a byte of output and
//! none says anything of another. A [`Secret`] never shows itself in a log (S7).

use std::fmt;

use localixd_contracts::ext::account::AttemptId;
use localixd_contracts::wire::base64::encode_url;
use sha2::{Digest, Sha256};
use zeroize::{Zeroize as _, Zeroizing};

use crate::dpop::DpopKey;
use crate::io::Seed;

/// A value that must not reach a log: a verifier, a code, a token. `Debug` hides it.
#[derive(Clone, PartialEq, Eq)]
pub struct Secret(String);

impl Secret {
    /// `text`, kept as a secret.
    #[must_use]
    pub const fn new(text: String) -> Self {
        Self(text)
    }

    /// The text, for the one place that sends it.
    #[must_use]
    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl Drop for Secret {
    fn drop(&mut self) {
        self.0.zeroize();
    }
}

impl fmt::Debug for Secret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Secret(..)")
    }
}

/// What one attempt is made of.
#[derive(Debug, Clone)]
pub struct Secrets {
    /// The attempt's id, 16 bytes as hex.
    pub attempt: AttemptId,
    /// PKCE's `code_verifier`: 32 bytes as base64url, 43 characters (RFC 7636 section 4.1).
    pub verifier: Secret,
    /// OAuth's `state`, checked on the browser's return.
    pub state: Secret,
    /// OpenID Connect's `nonce`, checked in the ID token.
    pub nonce: Secret,
    /// The key every request of the sign-in proves, kept with the refresh token once signed in.
    pub dpop: DpopKey,
}

fn labelled(label: &str, seed: &Seed) -> Zeroizing<[u8; 32]> {
    let mut hash = Sha256::new();
    hash.update(b"localixd account ");
    hash.update(label.as_bytes());
    hash.update([0]);
    hash.update(seed.0);
    Zeroizing::new(hash.finalize().into())
}

impl Secrets {
    /// Every secret of the attempt `seed` begins.
    #[must_use]
    pub fn from_seed(seed: &Seed) -> Self {
        let mut id = [0; 16];
        id.copy_from_slice(&labelled("attempt", seed)[..16]);
        let dpop = labelled("dpop", seed);
        Self {
            attempt: AttemptId::from_bytes(id),
            verifier: Secret(encode_url(&*labelled("verifier", seed))),
            state: Secret(encode_url(&*labelled("state", seed))),
            nonce: Secret(encode_url(&*labelled("nonce", seed))),
            dpop: DpopKey::from_seed(*dpop),
        }
    }
}

/// PKCE's `code_challenge` for `verifier` with the `S256` method (RFC 7636 section 4.2).
#[must_use]
pub fn challenge(verifier: &str) -> String {
    encode_url(&Sha256::digest(verifier.as_bytes()))
}
