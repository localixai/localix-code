//! The session service's wire (docs/SESSION.md) with no I/O: what a page sends (`POST
//! /auth/ticket`, `POST /auth/keep`) read into the domain's types and every answer to it written;
//! what the issuer answers (discovery, the token endpoint, UserInfo, a JWT's claims) read into this
//! crate's types for its adapter. The relay has no wire here: it is asked in the process.

mod issuer;
mod jwt;
mod page;

pub use issuer::{
    Discovery, TokenAnswer, read_discovery, read_token_error, read_tokens, read_userinfo,
};
pub use jwt::{id_claims, logout_claims, payload_exp, payload_gid};
pub use page::{
    BadWait, MAX_ASK, PROBLEM, error_body, keep_body, read_keep, read_ticket_ask, read_wait,
    session_body, signed_out_body, ticket_body,
};
