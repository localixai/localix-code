//! The fuzz target's property (`tests/support/fuzzing.rs`) run on stable over its seeds and over
//! seeded random bytes, so a regression shows in `cargo test` and not only under the fuzzer.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "test code"
)]

mod support {
    pub(crate) mod fuzzing;
}

use proptest::prelude::*;

#[test]
fn the_seeds_hold() {
    let dir = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../fuzz/corpus/channels_records"
    );
    for entry in std::fs::read_dir(dir).unwrap() {
        support::fuzzing::records(&std::fs::read(entry.unwrap().path()).unwrap());
    }
}

proptest! {
    #[test]
    fn any_bytes_hold(data in proptest::collection::vec(any::<u8>(), 0..4096)) {
        support::fuzzing::records(&data);
    }
}
