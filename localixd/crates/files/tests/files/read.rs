//! What a read's bytes mean: binary is said, not sent, unless the bytes are asked for (the
//! reading is `crates/fs/tests/fs/read.rs`).

use localixd_contracts::ext::files::FILE_READ_BYTES;
use localixd_contracts::wire::NonNegative;
use localixd_files::read::{
    ANCHOR_BYTES, ReadFile, SNIFF_BYTES, Span, anchor_span, answer, answer_slice, is_text,
};

fn read(size: u64, bytes: &[u8]) -> ReadFile {
    ReadFile {
        size,
        hash: "h".to_owned(),
        bytes: bytes.to_vec(),
    }
}

fn modified() -> NonNegative {
    NonNegative::try_from(1_732_000_000_000.5).unwrap()
}

#[test]
fn binary_is_said_not_sent() {
    let answered = answer(read(3, &[1, 0, 2]), modified(), false).unwrap();
    assert!(answered.binary);
    assert_eq!(answered.text, None);
    assert!(!answered.too_large);
}

#[test]
fn text_is_sent_whole_a_byte_that_is_not_utf8_replaced() {
    let answered = answer(read(4, b"a\xffb\n"), modified(), false).unwrap();
    assert_eq!(answered.text.as_deref(), Some("a\u{fffd}b\n"));
    assert!(!answered.binary);
}

#[test]
fn a_file_past_the_limit_is_hashed_and_its_text_not_sent() {
    let answered = answer(read(FILE_READ_BYTES + 1, b"text"), modified(), false).unwrap();
    assert!(answered.too_large);
    assert_eq!(answered.text, None);
    assert_eq!(answered.hash.as_deref(), Some("h"));
}

#[test]
fn bytes_asked_for_are_sent_whatever_they_are_while_the_file_is_small_enough() {
    let image = answer(read(3, &[1, 0, 2]), modified(), true).unwrap();
    assert_eq!(
        image.data.map(localixd_contracts::wire::Base64::into_bytes),
        Some(vec![1, 0, 2])
    );
    assert_eq!(image.text, None, "binary is still no text");
    let text = answer(read(3, b"ab\n"), modified(), true).unwrap();
    assert_eq!(text.text.as_deref(), Some("ab\n"));
    assert_eq!(
        text.data.map(localixd_contracts::wire::Base64::into_bytes),
        Some(b"ab\n".to_vec())
    );
    let large = answer(read(FILE_READ_BYTES + 1, b"head"), modified(), true).unwrap();
    assert_eq!(large.data, None, "past the limit only the head was read");
    let unasked = answer(read(3, &[1, 0, 2]), modified(), false).unwrap();
    assert_eq!(unasked.data, None);
}

#[test]
fn only_the_first_bytes_tell_text_from_binary() {
    let mut late_nul = vec![b'a'; SNIFF_BYTES];
    late_nul.push(0);
    assert!(is_text(&late_nul));
    assert!(!is_text(b"\0"));
    assert!(is_text(b""));
}

#[test]
fn an_anchor_hashes_the_bytes_before_it_fewer_near_the_start() {
    assert_eq!(anchor_span(10), Span { start: 0, len: 10 });
    assert_eq!(
        anchor_span(ANCHOR_BYTES + 5),
        Span {
            start: 5,
            len: ANCHOR_BYTES
        }
    );
    assert_eq!(anchor_span(0).len, 0);
}

#[test]
fn a_slice_of_a_file_past_the_limit_is_sent_with_its_size_and_no_text_or_hash() {
    let size = FILE_READ_BYTES * 2;
    let slice = answer_slice(size, modified(), vec![0, 1, 2]).unwrap();
    assert_eq!(slice.size.get(), size, "the whole file's size");
    assert_eq!((slice.hash, slice.text), (None, None));
    assert!(slice.binary && !slice.too_large);
    let bytes = slice.data.map(localixd_contracts::wire::Base64::into_bytes);
    assert_eq!(bytes, Some(vec![0, 1, 2]));
    let past = answer_slice(size, modified(), Vec::new()).unwrap();
    assert_eq!(
        past.data.map(|data| data.into_bytes().len()),
        Some(0),
        "past the end"
    );
}
