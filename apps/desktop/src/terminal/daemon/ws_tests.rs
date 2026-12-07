//! The WebSocket's framing and upgrade, as RFC 6455 has them and localixd's socket speaks them.

use std::io::{BufReader, Write as _};
use std::os::unix::net::UnixStream;

use super::{Heard, accept, frame, reader, refused};

#[test]
fn the_accept_key_is_rfc_6455s_example() {
    // RFC 6455, 1.3.
    assert_eq!(
        accept("dGhlIHNhbXBsZSBub25jZQ=="),
        "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="
    );
}

#[test]
fn an_upgrade_is_refused_unless_it_is_101_to_a_websocket_with_the_key() {
    let ok =
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: k\r\n";
    assert_eq!(refused(ok, "k"), None);
    assert!(refused(ok, "other").unwrap().contains("another key"));
    assert!(
        refused("HTTP/1.1 426 Upgrade Required\r\n", "k")
            .unwrap()
            .contains("426")
    );
    let plain = "HTTP/1.1 101 Switching Protocols\r\nSec-WebSocket-Accept: k\r\n";
    assert!(refused(plain, "k").unwrap().contains("no WebSocket"));
}

#[test]
fn a_frame_is_final_masked_and_sized_in_each_of_the_three_lengths() {
    for len in [0, 125, 126, 65535, 65536] {
        let payload = vec![b'x'; len];
        let sent = frame(0x1, &payload, [1, 2, 3, 4]);
        assert_eq!(sent[0], 0x81, "{len}");
        assert_eq!(sent[1] & 0x80, 0x80, "{len}: masked");
        let head = match len {
            0..126 => 2,
            126..65536 => 4,
            _ => 10,
        };
        assert_eq!(sent.len(), head + 4 + len, "{len}");
        let mask = &sent[head..head + 4];
        let back: Vec<u8> = (sent[head + 4..].iter().zip(mask.iter().cycle()))
            .map(|(b, m)| b ^ m)
            .collect();
        assert_eq!(back, payload, "{len}");
    }
}

/// What a server's bytes read as.
fn heard(bytes: &[u8]) -> Vec<Heard> {
    let (mut server, client) = UnixStream::pair().unwrap();
    server.write_all(bytes).unwrap();
    drop(server);
    let mut reader = reader(BufReader::new(client));
    let mut all = vec![];
    loop {
        let next = reader.next();
        let end = next == Heard::Closed;
        all.push(next);
        if end {
            return all;
        }
    }
}

#[test]
fn a_message_in_pieces_is_whole_a_ping_is_said_and_the_end_is_closed() {
    // "Hel" not final, a ping between, "lo" final (RFC 6455, 5.4 and 5.5).
    let mut bytes = vec![
        0x01, 3, b'H', b'e', b'l', 0x89, 1, b'p', 0x80, 2, b'l', b'o',
    ];
    bytes.extend([0x81, 2, b'h', b'i', 0x88, 0]);
    assert_eq!(
        heard(&bytes),
        [
            Heard::Ping(vec![b'p']),
            Heard::Text("Hello".into()),
            Heard::Text("hi".into()),
            Heard::Closed
        ]
    );
}

#[test]
fn a_frame_cut_short_or_no_text_ends_the_connection() {
    assert_eq!(heard(&[0x81, 5, b'a']), [Heard::Closed]);
    assert_eq!(heard(&[0x81, 1, 0xff]), [Heard::Closed]);
}
