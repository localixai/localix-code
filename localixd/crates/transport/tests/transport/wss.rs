//! Sockets out against a relay on 127.0.0.1, once admitted (`admit.rs`): a stream carries binary
//! frames both ways and closes 1003 on text and 1008 past its bound, pings are heard on the link
//! and answered, the relay's close is its code and a connection that ends without a close frame
//! is `closed (1006)`, a sender waits on a peer that does not read, `ws://` is dialled only to
//! this machine, and `wss://` is TLS checked against the system's trust.

use std::sync::Arc;
use std::time::Duration;

use futures::{SinkExt as _, StreamExt as _};
use localixd_transport::{
    ControlEvent, DialError, MOST_BUFFERED, StreamEnd, WORD_MOST, dial_control, dial_stream,
};
use tokio::net::TcpListener;
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;

use crate::relay::{Relay, closed_with, serve, text, to};

#[tokio::test]
async fn a_frame_crosses_both_ways_after_the_admission() {
    let (url, mut accepted) = serve(Relay::FINE).await;
    let stream = dial_stream(to(&url, 1024)).await.unwrap();
    let mut socket = accepted.recv().await.unwrap().socket;
    assert_eq!(text(&mut socket).await, "proof 7");
    assert_eq!(text(&mut socket).await, "hello");
    let (mut sender, mut frames) = stream.split();
    socket
        .send(Message::Ping(b"alive".to_vec().into()))
        .await
        .unwrap();
    socket
        .send(Message::Binary(vec![1, 2, 3].into()))
        .await
        .unwrap();
    assert_eq!(
        frames.next().await.unwrap(),
        vec![1, 2, 3],
        "the ping never surfaced"
    );
    sender.send(vec![4, 5]).await.unwrap();
    loop {
        match socket.next().await.unwrap().unwrap() {
            Message::Binary(bytes) => break assert_eq!(&bytes[..], [4, 5]),
            Message::Pong(said) => assert_eq!(&said[..], b"alive"),
            other @ (Message::Text(_)
            | Message::Ping(_)
            | Message::Close(_)
            | Message::Frame(_)) => panic!("{other:?}"),
        }
    }
    sender.close(4400, "e2e_failed").await;
    assert_eq!(closed_with(&mut socket).await, 4400);
    assert_eq!(frames.next().await, None);
    let here = StreamEnd::Here {
        code: 4400,
        reason: "e2e_failed".to_owned(),
    };
    assert_eq!(frames.ended(), Some(here));
}

#[tokio::test]
async fn the_relays_one_word_before_the_first_frame_is_kept_and_read_apart() {
    let (url, mut accepted) = serve(Relay::FINE).await;
    let (_sender, mut frames) = dial_stream(to(&url, 1024)).await.unwrap().split();
    let mut socket = accepted.recv().await.unwrap().socket;
    assert_eq!(frames.word(), None, "nothing said yet");
    socket
        .send(Message::text(r#"{"client":"member"}"#))
        .await
        .unwrap();
    socket.send(Message::Binary(vec![9].into())).await.unwrap();
    assert_eq!(frames.next().await, Some(vec![9]), "the word is no frame");
    assert_eq!(frames.word(), Some(r#"{"client":"member"}"#));
}

#[tokio::test]
async fn a_text_frame_on_a_stream_closes_it_1003_and_one_past_its_bound_1008() {
    let (url, mut accepted) = serve(Relay::FINE).await;
    let word = || Message::text(r#"{"client":"guest"}"#);
    let long = Message::text("x".repeat(WORD_MOST + 1));
    let wide = 1024;
    for (most, before, sent, code, reason) in [
        // A text after a frame, a second word, a word past its bound: not the relay's one word.
        (
            wide,
            Some(Message::Binary(vec![1].into())),
            word(),
            1003,
            "binary frames only",
        ),
        (wide, Some(word()), word(), 1003, "binary frames only"),
        (wide, None, long, 1003, "binary frames only"),
        (
            16,
            None,
            Message::Binary(vec![0; 17].into()),
            1008,
            "message too large",
        ),
    ] {
        let (_sender, mut frames) = dial_stream(to(&url, most)).await.unwrap().split();
        let mut socket = accepted.recv().await.unwrap().socket;
        let was_frame = matches!(before, Some(Message::Binary(_)));
        if let Some(before) = before {
            socket.send(before).await.unwrap();
        }
        if was_frame {
            assert_eq!(frames.next().await, Some(vec![1]));
        }
        socket.send(sent).await.unwrap();
        assert_eq!(frames.next().await, None);
        let here = StreamEnd::Here {
            code,
            reason: reason.to_owned(),
        };
        assert_eq!(frames.ended(), Some(here));
        assert_eq!(closed_with(&mut socket).await, code);
    }
}

#[tokio::test]
async fn the_link_hears_text_and_pings_and_ends_with_the_relays_code() {
    let (url, mut accepted) = serve(Relay::FINE).await;
    let mut link = dial_control(to(&url, 1024)).await.unwrap();
    let mut socket = accepted.recv().await.unwrap().socket;
    socket
        .send(Message::text(r#"{"open":"stream-0001"}"#))
        .await
        .unwrap();
    socket.send(Message::Ping(Vec::new().into())).await.unwrap();
    assert_eq!(
        link.next().await,
        ControlEvent::Text(r#"{"open":"stream-0001"}"#.to_owned())
    );
    assert_eq!(link.next().await, ControlEvent::Heard);
    socket
        .close(Some(CloseFrame {
            code: 4000.into(),
            reason: "".into(),
        }))
        .await
        .unwrap();
    assert_eq!(link.next().await, ControlEvent::Closed(4000));
    assert_eq!(link.next().await, ControlEvent::Closed(4000));
    link.terminate();

    let mut link = dial_control(to(&url, 1024)).await.unwrap();
    let mut socket = accepted.recv().await.unwrap().socket;
    // The admission read first, so the end is a FIN and not a reset of unread bytes.
    text(&mut socket).await;
    text(&mut socket).await;
    drop(socket);
    assert_eq!(
        link.next().await,
        ControlEvent::Ended("closed (1006)".to_owned())
    );
}

#[tokio::test]
async fn a_sender_waits_on_a_peer_that_does_not_read() {
    let (url, mut accepted) = serve(Relay::FINE).await;
    let (mut sender, _frames) = dial_stream(to(&url, 1024)).await.unwrap().split();
    let _unread = accepted.recv().await.unwrap().socket;
    let frame = vec![7; 1 << 20];
    let mut sent = 0usize;
    while tokio::time::timeout(Duration::from_millis(300), sender.send(frame.clone()))
        .await
        .is_ok()
    {
        sent += frame.len();
        assert!(
            sent < 16 * MOST_BUFFERED,
            "{sent} bytes sent to a peer that reads none"
        );
    }
}

#[tokio::test]
async fn a_stream_both_halves_of_which_are_dropped_leaves_the_relay() {
    let (url, mut accepted) = serve(Relay::FINE).await;
    let (mut sender, frames) = dial_stream(to(&url, 1024)).await.unwrap().split();
    let mut socket = accepted.recv().await.unwrap().socket;
    sender.send(vec![1]).await.unwrap();
    // The stream's task waits for the peer's next frame, as a dial given up on does.
    tokio::time::sleep(Duration::from_millis(50)).await;
    drop((sender, frames));
    let mut heard = Vec::new();
    let ended = tokio::time::timeout(Duration::from_secs(5), async {
        while let Some(Ok(message)) = socket.next().await {
            if let Message::Binary(frame) = message {
                heard.push(frame.to_vec());
            }
        }
    });
    ended.await.expect("the relay still holds the stream");
    assert_eq!(heard, [vec![1]], "what was sent before is said first");
}

#[tokio::test]
async fn close_now_ends_a_stalled_stream_promptly() {
    let (url, mut accepted) = serve(Relay::FINE).await;
    let (mut sender, mut frames) = dial_stream(to(&url, 1024)).await.unwrap().split();
    let _unread = accepted.recv().await.unwrap().socket;
    let frame = vec![7; 1 << 20];
    // Fill the socket's send buffer until outbound writes stall.
    while tokio::time::timeout(Duration::from_millis(200), sender.send(frame.clone()))
        .await
        .is_ok()
    {}
    // Revocation (`close_now`) must interrupt the stalled write promptly without blocking.
    sender.close_now(4403, "revoked");
    let next = tokio::time::timeout(Duration::from_secs(5), frames.next())
        .await
        .expect("close_now must terminate a stalled stream promptly");
    assert!(next.is_none());
    assert_eq!(
        frames.ended(),
        Some(StreamEnd::Here {
            code: 4403,
            reason: "revoked".to_owned(),
        })
    );
}

#[tokio::test]
async fn plain_ws_is_dialled_only_to_this_machine() {
    let refused = dial_control(to("ws://example.com/link", 1024))
        .await
        .unwrap_err();
    let DialError::Failed(said) = refused else {
        panic!("{refused:?}")
    };
    assert!(said.contains("only wss://"), "{said}");
}

#[tokio::test]
async fn wss_is_tls_and_a_certificate_the_system_does_not_trust_is_refused() {
    use rustls::pki_types::{CertificateDer, PrivateKeyDer};
    let fixtures = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/transport/fixtures");
    let cert =
        CertificateDer::from(std::fs::read(format!("{fixtures}/self-signed.crt.der")).unwrap());
    let key =
        PrivateKeyDer::try_from(std::fs::read(format!("{fixtures}/self-signed.key.der")).unwrap())
            .unwrap();
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let config = rustls::ServerConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_no_client_auth()
        .with_single_cert(vec![cert], key)
        .unwrap();
    let acceptor = tokio_rustls::TlsAcceptor::from(Arc::new(config));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let (told, mut handshook) = mpsc::channel(1);
    tokio::spawn(async move {
        let (tcp, _) = listener.accept().await.unwrap();
        let _ = told.send(acceptor.accept(tcp).await.is_ok()).await;
    });
    let url = format!("wss://localhost:{port}/link");
    let refused = dial_control(to(&url, 1024)).await.unwrap_err();
    let DialError::Failed(said) = refused else {
        panic!("{refused:?}")
    };
    assert!(said.contains("certificate"), "{said}");
    assert_eq!(
        handshook.recv().await,
        Some(false),
        "the server saw a TLS handshake refused"
    );
}
