//! An account's device trust log and the short-code enrolment, layer 1 and sans-IO (AGENTS.md
//! R2, P1; `docs/trust.md`).
//!
//! The account's devices are an append-only log the devices themselves sign: the relay stores and
//! serves it and cannot forge an entry. [`Entry`] is an entry's byte form, read strictly;
//! [`State::apply`] the one judge of whether it follows; [`Log`] a device's copy, which grows only
//! by continuations and names a rollback, a fork or another log as a [`Conflict`]. A new device
//! joins through an enrolment ([`enroll`]): it asks, a device of the log answers, and a person
//! types on that device the six-digit code ([`sas::Code`]) the new one shows, bound by commit and
//! reveal so a relay in the middle cannot choose its way to a match.
//!
//! What travels: the relay's pages of the log and its link frames ([`relay`]), and the heads two
//! devices tell each other in their handshake ([`payload`]).
//!
//! What the shell owns: the randomness (a log's id, a request's id, ephemeral keys), the clock,
//! storage, the relay's HTTP and link, and the person.

mod bytes;
pub mod enroll;
mod entry;
pub mod frames;
mod ids;
mod log;
pub mod payload;
mod record;
pub mod relay;
pub mod sas;
mod state;
mod token;

pub use bytes::{Limit, Text, TextError};
pub use entry::{Body, EnrollKey, Entry, Kind, MAGIC, MAX_ENTRY_BYTES, Malformed, Unsigned};
pub use ids::{HASH_BYTES, Hash, ID_BYTES, KeyId, LogId, hex, unhex};
pub use log::{Conflict, Head, Log, Standing};
pub use record::{DeviceRecord, SIGNATURE_BYTES, pop_message};
pub use state::{Device, Enrolment, MAX_DEVICES, MAX_ENROLL_KEYS, MAX_ENTRIES, Refused, State};
pub use token::{ENROLL_KEY_PREFIX, EnrollToken, TokenError, enroll_key_text, read_enroll_key};
