//! An entry of the account's trust log, as any bytes the relay could hand over (V5): `Entry::parse`
//! never panics; an entry it takes is the bytes it was given, its signed part is `U` written
//! again, and its hash is theirs; applied as a log's first entry it is refused or makes a state
//! of one device whose head is that hash.
//!
//!   cargo +nightly fuzz run trust_entry fuzz/corpus/trust_entry

#![no_main]

use libfuzzer_sys::fuzz_target;
use localixd_trust::{Entry, Hash, State};

fuzz_target!(|data: &[u8]| {
    let Ok(entry) = Entry::parse(data) else {
        return;
    };
    assert_eq!(entry.bytes(), data);
    assert_eq!(entry.unsigned().bytes(), entry.signed_part());
    assert_eq!(entry.hash(), Hash::of(data));
    if let Ok(state) = State::apply(None, &entry) {
        assert_eq!(state.devices().len(), 1);
        assert_eq!(state.head(), entry.hash());
    }
});
