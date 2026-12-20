//! Records' plaintexts, frames and messages as a peer could send them (V5): nothing panics, a
//! frame read writes back as its bytes, a session stays within its bounds. The property is
//! `localixd-channels`'s, shared with its stable tests (`crates/channels/tests/support/fuzzing.rs`).
//!
//!   cargo +nightly fuzz run channels_records fuzz/corpus/channels_records -- -malloc_limit_mb=64

#![no_main]

use libfuzzer_sys::fuzz_target;

#[path = "../../crates/channels/tests/support/fuzzing.rs"]
mod fuzzing;

fuzz_target!(|data: &[u8]| {
    fuzzing::records(data);
});
