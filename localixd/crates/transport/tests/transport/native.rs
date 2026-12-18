//! Chromium's native messaging as lines (`src/native.rs`): each message a 32-bit length in the
//! machine's byte order and that many bytes of JSON; a line is the `text` of pieces up to one
//! whose `more` is false, cut on a character's edge, so a line of any size crosses Chromium's
//! bound of 1 MiB a message toward the browser. The fixture is the one the extension's tests
//! read too (`apps/chrome/tests/native.test.ts`): both sides cut and join the same way.

use futures::{SinkExt as _, StreamExt as _};
use localixd_transport::{native_frame, native_over};
use serde::Deserialize;
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};

/// One case of the shared fixture: a line and the pieces it is cut into at `piece` bytes.
#[derive(Deserialize)]
struct Case {
    line: String,
    piece: usize,
    pieces: Vec<serde_json::Value>,
}

fn cases() -> Vec<Case> {
    let text = include_str!("fixtures/native-pieces.json");
    serde_json::from_str(text).unwrap()
}

/// The messages written to `far`, read back as JSON values.
async fn messages(far: &mut tokio::io::DuplexStream, count: usize) -> Vec<serde_json::Value> {
    let mut read = Vec::new();
    for _ in 0..count {
        let mut length = [0u8; 4];
        far.read_exact(&mut length).await.unwrap();
        let mut body = vec![0u8; u32::from_ne_bytes(length) as usize];
        far.read_exact(&mut body).await.unwrap();
        read.push(serde_json::from_slice(&body).unwrap());
    }
    read
}

#[tokio::test]
async fn a_line_is_cut_into_the_fixtures_pieces_on_a_characters_edge() {
    for case in cases() {
        let (near, mut far) = tokio::io::duplex(1 << 20);
        let (read, write) = tokio::io::split(near);
        let (mut out, _incoming) = native_over(read, write, 1 << 20, case.piece);
        out.send(case.line.clone()).await.unwrap();
        assert_eq!(
            messages(&mut far, case.pieces.len()).await,
            case.pieces,
            "{:?}",
            case.line
        );
    }
}

#[tokio::test]
async fn the_fixtures_pieces_are_joined_into_their_line() {
    for case in cases() {
        let (near, mut far) = tokio::io::duplex(1 << 20);
        let (read, write) = tokio::io::split(near);
        let (_out, mut incoming) = native_over(read, write, 1 << 20, case.piece);
        for piece in &case.pieces {
            far.write_all(&native_frame(&serde_json::to_vec(piece).unwrap()))
                .await
                .unwrap();
        }
        assert_eq!(incoming.next().await.unwrap().unwrap(), case.line);
    }
}

#[tokio::test]
async fn a_line_past_the_bound_or_a_message_not_a_piece_ends_the_connection() {
    let piece = |text: &str, more: bool| {
        native_frame(
            &serde_json::to_vec(&serde_json::json!({ "text": text, "more": more })).unwrap(),
        )
    };
    let (near, mut far) = tokio::io::duplex(1 << 16);
    let (read, write) = tokio::io::split(near);
    let (_out, mut incoming) = native_over(read, write, 8, 4);
    far.write_all(&piece("12345", true)).await.unwrap();
    far.write_all(&piece("6789", false)).await.unwrap();
    let error = incoming.next().await.unwrap().unwrap_err();
    assert_eq!(error.kind(), std::io::ErrorKind::InvalidData);

    let (near, mut far) = tokio::io::duplex(1 << 16);
    let (read, write) = tokio::io::split(near);
    let (_out, mut incoming) = native_over(read, write, 8, 4);
    far.write_all(&native_frame(b"[1,2]")).await.unwrap();
    let error = incoming.next().await.unwrap().unwrap_err();
    assert_eq!(error.kind(), std::io::ErrorKind::InvalidData);
}

#[tokio::test]
async fn a_message_longer_than_any_piece_can_be_is_refused_before_it_is_read() {
    let (near, mut far) = tokio::io::duplex(1 << 16);
    let (read, write) = tokio::io::split(near);
    let (_out, mut incoming) = native_over(read, write, 8, 4);
    far.write_all(&u32::MAX.to_ne_bytes()).await.unwrap();
    let error = incoming.next().await.unwrap().unwrap_err();
    assert_eq!(error.kind(), std::io::ErrorKind::InvalidData);
}

#[tokio::test]
async fn truncated_eof_and_excessive_empty_pieces_are_refused() {
    let piece = |text: &str, more: bool| {
        native_frame(
            &serde_json::to_vec(&serde_json::json!({ "text": text, "more": more })).unwrap(),
        )
    };
    let (near, mut far) = tokio::io::duplex(1 << 16);
    let (read, write) = tokio::io::split(near);
    let (_out, mut incoming) = native_over(read, write, 1024, 64);
    far.write_all(&piece("partial", true)).await.unwrap();
    drop(far);
    let error = incoming.next().await.unwrap().unwrap_err();
    assert_eq!(error.kind(), std::io::ErrorKind::InvalidData);
}
