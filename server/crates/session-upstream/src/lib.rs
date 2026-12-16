//! The session service's upstreams over HTTPS (docs/SESSION.md): `HttpIssuer`, the client
//! `code-web` of the issuer (its discovery read on first need and kept, the token endpoint with
//! `client_secret_basic`, UserInfo, RFC 7009 revocation, and the RS256 signatures of its ID and
//! logout tokens checked against its JWKS, fetched again at most once per gap on an unknown key);
//! and `HttpRelay`, the relay asked with the account's token and the page's origin. Every call has
//! the configured deadline; an answer that does not come is never taken for a refusal.

mod issuer;
mod jws;
mod keys;
mod relay;
mod trail;

pub use issuer::{HttpIssuer, IssuerConfig};
pub use relay::HttpRelay;
