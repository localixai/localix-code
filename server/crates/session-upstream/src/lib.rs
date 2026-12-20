//! The session service's issuer upstream over HTTPS (docs/SESSION.md): `HttpIssuer`, the client
//! `code-web` of the issuer (its discovery read on first need and kept, the token endpoint with
//! `client_secret_basic`, UserInfo, RFC 7009 revocation, and the RS256 signatures of its ID and
//! logout tokens checked against its JWKS, fetched again at most once per gap on an unknown key).
//! Every call has the configured deadline; an answer that does not come is never taken for a
//! refusal. The relay runs in the same process (`code-server`'s bridge).

mod issuer;
mod keys;
mod trail;

pub use issuer::{HttpIssuer, IssuerConfig};
