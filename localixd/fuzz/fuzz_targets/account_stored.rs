//! `account.json` as the disk could hold it (V5): any bytes. Nothing panics, a refusal never
//! repeats a value it read (the file holds a refresh token, S7), and a record read is written
//! back to the same record.

#![no_main]

use libfuzzer_sys::fuzz_target;
use localixd_account::Stored;

fuzz_target!(|data: &[u8]| {
    match Stored::from_bytes(data) {
        Ok(stored) => assert_eq!(Stored::from_bytes(&stored.to_bytes()).ok(), Some(stored)),
        Err(said) => assert!(said.starts_with("version ") || said.contains(" at line ")),
    }
});
