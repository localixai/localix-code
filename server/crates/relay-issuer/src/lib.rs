//! The issuer's published keys (docs/RELAY.md, "Admission"): its discovery document, whose
//! `issuer` must be the one configured, then the RSA keys of its `jwks_uri`. The relay fetches
//! them at start, again on a `kid` it does not know and once those it holds are ten minutes old, at
//! most once per gap.

mod issuer;
mod jwks;

pub use issuer::{IssuerError, IssuerJwks};
