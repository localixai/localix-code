//! The `messages` discipline (`docs/channels.md`, "Disciplines"): any messages, cut anyhow, read
//! back whole and in order; a compressible body is deflated and one that would grow is not; an
//! unknown flag and a body past the bound are refused.

#![allow(clippy::unwrap_used, clippy::expect_used, reason = "test code")]

use localixd_channels::message::{self, Bad, MESSAGE_MOST, Reader};
use proptest::prelude::*;

proptest! {
    #[test]
    fn messages_cut_anyhow_read_back_whole_and_in_order(
        bodies in proptest::collection::vec(proptest::collection::vec(any::<u8>(), 0..5000), 1..12),
        deflate in any::<bool>(),
        cut in 1usize..700,
    ) {
        let stream: Vec<u8> = bodies.iter().flat_map(|b| message::write(b, deflate).unwrap()).collect();
        let mut reader = Reader::default();
        let mut got = Vec::new();
        for piece in stream.chunks(cut) {
            got.extend(reader.take(piece).unwrap());
        }
        prop_assert_eq!(got, bodies);
        prop_assert_eq!(reader.held(), 0);
    }
}

#[test]
fn a_compressible_body_is_deflated_and_a_random_one_is_not() {
    let text = "the same line again\n".repeat(200);
    let written = message::write(text.as_bytes(), true).unwrap();
    assert_eq!(written[4], 1, "deflated");
    assert!(written.len() < text.len() / 4);
    let mut state = 0x9E37_79B9_7F4A_7C15_u64;
    let noise: Vec<u8> = (0..4096)
        .map(|_| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            state.to_be_bytes()[0]
        })
        .collect();
    let written = message::write(&noise, true).unwrap();
    assert_eq!(
        written[4], 0,
        "kept as it was when deflating would not save"
    );
}

#[test]
fn an_unknown_flag_and_a_body_past_the_bound_are_refused() {
    let mut reader = Reader::default();
    assert_eq!(reader.take(&[0, 0, 0, 2, 2, b'x']), Err(Bad::Flags));
    let mut reader = Reader::default();
    let length = u32::try_from(MESSAGE_MOST + 2).unwrap().to_be_bytes();
    assert_eq!(reader.take(&length), Err(Bad::TooLarge));
    assert_eq!(
        message::write(&vec![0; MESSAGE_MOST + 1], false),
        Err(Bad::TooLarge)
    );
}
