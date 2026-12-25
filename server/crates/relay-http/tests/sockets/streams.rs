//! Streams over real sockets: a client paired with a machine by `open` and by the spare, binary
//! frames both ways unchanged and in order, a text frame (`1003`), a frame past 32 MiB (`1008`),
//! and one end's close reaching the other: its own code and reason when it is `1000` or an
//! application's (`4000` to `4999`), `1000` for any other.

use super::harness::{Client, Device, Lab, closed, next_binary, next_text};
use futures_util::SinkExt as _;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;

/// A machine of `a` on the link, a client of `a`, and the stream between them by `open`.
pub(crate) async fn paired(lab: &Lab) -> (Client, Client, Client) {
    let machine = Device::new(1);
    let mut link = lab.link("a", &machine, "desk").await;
    let client = lab
        .proven(
            &format!("/v1/connect/{}", machine.id()),
            "a",
            &Device::new(2),
        )
        .await;
    let open: serde_json::Value = serde_json::from_str(&next_text(&mut link).await).unwrap();
    let id = open["open"].as_str().unwrap();
    assert_eq!(id.len(), 32);
    let stream = lab.proven(&format!("/v1/stream/{id}"), "a", &machine).await;
    (link, client, stream)
}

/// Sends `frames` from `from` and reads them at `to`, unchanged and in order.
async fn carried(from: &mut Client, to: &mut Client, frames: &[Vec<u8>]) {
    for frame in frames {
        from.send(Message::binary(frame.clone())).await.unwrap();
    }
    for frame in frames {
        assert_eq!(&next_binary(to).await, frame);
    }
}

fn frames(seed: u8) -> Vec<Vec<u8>> {
    vec![
        vec![seed],
        (0..=255).collect(),
        // Past the 4 KiB a socket's buffer starts with, within the 64 KiB a frame holds.
        vec![seed; 60_000],
        Vec::new(),
        vec![0x01, 0xff, seed],
    ]
}

#[tokio::test]
async fn an_opened_stream_carries_bytes_both_ways_unchanged_and_in_order() {
    let lab = Lab::start().await;
    let (_link, mut client, mut stream) = paired(&lab).await;
    carried(&mut client, &mut stream, &frames(1)).await;
    carried(&mut stream, &mut client, &frames(2)).await;
    client.send(Message::Close(None)).await.unwrap();
    assert_eq!(closed(&mut stream).await, (1000, String::new()));
}

/// A burst that lies whole in the socket when the relay comes to read it: more frames than it takes
/// in one go. One frame lost here is a record that never opens at the other end.
async fn burst(from: &mut Client, to: &mut Client) {
    let frames: Vec<Vec<u8>> = (0..=199u8).map(|n| vec![n; 100]).collect();
    for frame in &frames {
        from.feed(Message::binary(frame.clone())).await.unwrap();
    }
    from.flush().await.unwrap();
    for frame in &frames {
        assert_eq!(&next_binary(to).await, frame, "frame {}", frame[0]);
    }
}

#[tokio::test]
async fn a_burst_of_many_frames_reaches_the_client_whole_and_in_order() {
    let lab = Lab::start().await;
    let (_link, mut client, mut stream) = paired(&lab).await;
    burst(&mut stream, &mut client).await;
}

#[tokio::test]
async fn a_burst_of_many_frames_reaches_the_machine_whole_and_in_order() {
    let lab = Lab::start().await;
    let (_link, mut client, mut stream) = paired(&lab).await;
    burst(&mut client, &mut stream).await;
}

#[tokio::test]
async fn a_spare_takes_the_next_client_at_once() {
    let lab = Lab::start().await;
    let machine = Device::new(1);
    let _link = lab.link("a", &machine, "desk").await;
    let mut spare = lab.spare("a", &machine).await;
    let mut client = lab
        .proven(
            &format!("/v1/connect/{}", machine.id()),
            "a",
            &Device::new(2),
        )
        .await;
    carried(&mut client, &mut spare, &frames(3)).await;
    carried(&mut spare, &mut client, &frames(4)).await;
}

#[tokio::test]
async fn a_text_frame_on_a_stream_closes_its_sender_1003_and_the_other_1000() {
    let lab = Lab::start().await;
    let (_link, mut client, mut stream) = paired(&lab).await;
    client.send(Message::text("hello")).await.unwrap();
    assert_eq!(
        closed(&mut client).await,
        (1003, "binary frames only".into())
    );
    assert_eq!(closed(&mut stream).await, (1000, String::new()));
}

#[tokio::test]
async fn a_frame_of_64_kib_passes_and_one_byte_more_closes_1008() {
    let lab = Lab::start().await;
    let (_link, mut client, mut stream) = paired(&lab).await;
    let whole = vec![7u8; 64 * 1024];
    client.send(Message::binary(whole.clone())).await.unwrap();
    assert_eq!(next_binary(&mut stream).await.len(), whole.len());
    // The relay refuses the frame by its header and closes while the rest is still being sent.
    let _cut = stream.send(Message::binary(vec![8u8; 64 * 1024 + 1])).await;
    assert_eq!(
        closed(&mut stream).await,
        (1008, "message too large".into())
    );
    assert_eq!(closed(&mut client).await, (1000, String::new()));
}

/// A close of `code` and `reason` sent by `from`.
async fn close_with(from: &mut Client, code: u16, reason: &str) {
    let frame = CloseFrame {
        code: code.into(),
        reason: reason.to_owned().into(),
    };
    from.send(Message::Close(Some(frame))).await.unwrap();
}

#[tokio::test]
async fn the_machines_own_close_reaches_the_client_as_it_was_sent() {
    let lab = Lab::start().await;
    let (_link, mut client, mut stream) = paired(&lab).await;
    close_with(&mut stream, 4403, "revoked").await;
    assert_eq!(closed(&mut client).await, (4403, "revoked".to_owned()));
}

#[tokio::test]
async fn a_close_about_the_connection_reaches_the_other_end_as_1000() {
    let lab = Lab::start().await;
    let (_link, mut client, mut stream) = paired(&lab).await;
    close_with(&mut client, 1001, "going").await;
    assert_eq!(closed(&mut stream).await, (1000, String::new()));
}
