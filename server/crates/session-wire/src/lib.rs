//! The session service's wire (docs/SESSION.md) with no I/O: what a page sends (`POST
//! /auth/ticket`, `POST /auth/keep`) read into the domain's types and every answer to it written;
//! what the issuer answers (discovery, the token endpoint, UserInfo, a JWT's claims) and what the
//! relay answers (a ticket, a renewal) read into this crate's types for the adapters.

mod issuer;
mod jwt;
mod page;
mod relay;

pub use issuer::{
    Discovery, TokenAnswer, read_discovery, read_token_error, read_tokens, read_userinfo,
};
pub use jwt::{id_claims, logout_claims, payload_exp, payload_gid};
pub use page::{
    BadWait, MAX_ASK, PROBLEM, error_body, keep_body, read_keep, read_ticket_ask, read_wait,
    session_body, signed_out_body, ticket_body,
};
pub use relay::{read_renewed, read_ticket, renew_body, ticket_ask_body};
