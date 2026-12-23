//! What localixd speaks, written at build time from its own schemas (`build/protocol.rs`): a type per method
//! with its params and result (`agent`, what the daemon answers; `client`, what it asks and tells),
//! the types of what is sent, the `_meta` keys, the error codes, and the peer that reads and writes
//! them with no I/O.

include!(concat!(env!("OUT_DIR"), "/protocol/mod.rs"));
