//! An enrolment key's text (`docs/trust.md`, "Enrolment keys"): its seed and the hash of the entry
//! that added it, read back as they were; a key of the form before, a seed alone, is told apart
//! from what is no key at all.

#![allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]

#[path = "support/chains.rs"]
mod chains;

use localixd_contracts::wire::base64::encode_url;
use localixd_trust::{Hash, TokenError, enroll_key_text, read_enroll_key};

#[test]
fn a_key_reads_back_to_its_seed_and_its_entry() {
    let (log, entries) = chains::second_chain();
    let entry = entries.get(1).unwrap().hash();
    let text = enroll_key_text(&chains::enroll_key(), &entry);
    assert_eq!(text.len(), 90);
    let read = read_enroll_key(&format!(" {}\n", *text)).unwrap();
    assert_eq!(read.key.public(), chains::enroll_key().public());
    assert_eq!(read.entry, entry);
    assert!(log.holds(&read.entry));
    assert!(!chains::first_chain().0.holds(&read.entry));
}

#[test]
fn a_key_that_names_no_log_and_a_text_that_is_no_key_are_refused() {
    let refused = |text: &str| read_enroll_key(text).unwrap_err();
    let of = |bytes: &[u8]| format!("lxe_{}", encode_url(bytes));
    assert_eq!(refused(&of(&[3; 32])), TokenError::Unnamed);
    let whole = enroll_key_text(&chains::enroll_key(), &Hash::from_bytes([7; 32]));
    let unlike = [
        "",
        "lxe_",
        "lxe_*",
        whole.strip_prefix("lxe_").unwrap(),
        &of(&[3; 31]),
        &of(&[3; 63]),
        &of(&[3; 65]),
    ];
    for text in unlike {
        assert_eq!(refused(text), TokenError::Unlike, "{text}");
    }
}
