//! The relay's wire, pure (docs/RELAY.md): the text frames of the admission and the link read
//! into the domain's types and written from them, the lists `GET /v1/machines` and `GET
//! /v1/computers` answer, the body of `PUT /v1/machines/self`, and the
//! two request headers the relay reads, the subprotocol and the bearer token; the trust log's
//! pages, bodies and frames, the link's `auth`, enrollment and pairing frames, and a page's ticket. Keys, signatures and
//! challenges travel as base64url without padding. A frame of another shape reads as nothing; the
//! adapter decides what nothing costs (a proof that does not read is a wrong proof).

mod bytes;
mod computers;
mod enroll;
mod frames;
mod headers;
mod log;
mod machines;
mod pairing;
mod problem;
mod ticket;

pub use computers::{REMOTE_MOST, computers_json, read_remote};
pub use enroll::{
    AUTH_MOST, ENROLL_MOST, LinkFrame, Request, Step, cancel_frame, enroll_frame, held_frame,
    limited_frame, read_held, read_link_frame,
};
pub use frames::{
    HELLO_MOST, challenge_frame, client_frame, open_frame, read_hello, read_proof,
    restarting_frame, throttled_frame,
};
pub use headers::{SUBPROTOCOL, bearer, offers_subprotocol};
pub use log::{
    LOG_BODY_MOST, auth_ok_frame, log_error_json, log_frame, log_page_json, log_tip_json,
    read_entry_body,
};
pub use machines::machines_json;
pub use pairing::{PAIRING_MOST, Pairing, read_pairing};
pub use problem::{PROBLEM, problem_json};
pub use ticket::{
    TICKET_ASK_MOST, read_renew_ask, read_ticket, read_ticket_ask, renew_json, ticket_json,
};
