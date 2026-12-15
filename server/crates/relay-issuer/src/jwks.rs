//! A JSON Web Key Set as an issuer publishes it (RFC 7517 5): the members of each key the relay
//! reads.

use serde::Deserialize;

/// A key set.
#[derive(Deserialize)]
pub(crate) struct Jwks {
    pub(crate) keys: Vec<Jwk>,
}

/// One key; an RSA key has `n` and `e`.
#[derive(Deserialize)]
pub(crate) struct Jwk {
    pub(crate) kid: Option<String>,
    pub(crate) kty: String,
    pub(crate) n: Option<String>,
    pub(crate) e: Option<String>,
}
