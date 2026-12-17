//! A JSON Web Key Set as an issuer publishes it (RFC 7517 5): the members of each key the relay
//! reads.

use serde::Deserialize;

/// A key set.
#[derive(Deserialize)]
pub(crate) struct Jwks {
    pub(crate) keys: Vec<Jwk>,
}

/// One key; an RSA signing key has `n` and `e`, optional `use = "sig"` and optional `alg = "RS256"`.
#[derive(Deserialize)]
pub(crate) struct Jwk {
    pub(crate) kid: Option<String>,
    pub(crate) kty: String,
    #[serde(rename = "use")]
    pub(crate) use_: Option<String>,
    pub(crate) alg: Option<String>,
    pub(crate) n: Option<String>,
    pub(crate) e: Option<String>,
}
