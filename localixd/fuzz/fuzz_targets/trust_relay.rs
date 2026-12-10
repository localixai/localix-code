//! What the relay and a peer say about the account's trust log, as anyone could write it (V5): a
//! page of `GET /v1/log`, `POST /v1/log`'s answers, the link's `{"log"}` and `{"enroll"}` frames,
//! the heads an end-to-end stream's first payloads carry and an enrolment key's text never panic;
//! a page holds at most `PAGE_ENTRIES`, every entry in it one whole entry; an enrolment frame
//! read is written back as text that reads as the same frame.
//!
//!   cargo +nightly fuzz run trust_relay fuzz/corpus/trust_relay

#![no_main]

use libfuzzer_sys::fuzz_target;
use localixd_trust::relay::{PAGE_ENTRIES, read_error, read_log_frame, read_page, read_tip};
use localixd_trust::{Entry, frames, payload, read_enroll_key};

fuzz_target!(|data: &[u8]| {
    if let Some(page) = read_page(data) {
        assert!(page.entries.len() <= PAGE_ENTRIES);
        for entry in &page.entries {
            assert_eq!(Entry::parse(entry.bytes()).as_ref(), Ok(entry));
        }
    }
    let _ = read_tip(data);
    let _ = read_error(data);
    let _ = payload::read_opening(data);
    let _ = payload::read_answer(data);
    let Ok(text) = std::str::from_utf8(data) else {
        return;
    };
    let _ = read_log_frame(text);
    let _ = read_enroll_key(text);
    if let Some(heard) = frames::read(text) {
        let again = frames::read(&heard.frame.write()).map(|read| read.frame);
        assert_eq!(again.as_ref(), Some(&heard.frame));
    }
});
