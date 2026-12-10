//! A socket's admission at the relay: the token and the subprotocol arrive on the upgrade, the
//! challenge is answered with the caller's frames before the socket is handed on, and a relay that
//! refuses the upgrade, speaks another protocol, closes before its challenge or says something
//! else first gives no socket, each with its own error.

use localixd_transport::{DialError, dial_control, dial_stream};

use crate::relay::{Accepted, First, PROTOCOL, Relay, serve, text, to};

#[tokio::test]
async fn the_token_and_protocol_arrive_and_the_challenge_is_answered_first() {
    let (url, mut accepted) = serve(Relay::FINE).await;
    let _link = dial_control(to(&url, 1024)).await.unwrap();
    let Accepted {
        headers,
        mut socket,
    } = accepted.recv().await.unwrap();
    assert_eq!(headers["authorization"], "Bearer the-relay-token");
    assert_eq!(headers["sec-websocket-protocol"], PROTOCOL);
    assert_eq!(text(&mut socket).await, "proof 7");
    assert_eq!(text(&mut socket).await, "hello");
}

#[tokio::test]
async fn a_refused_upgrade_gives_its_status() {
    for status in [401, 426] {
        let relay = Relay {
            refuse: Some(status),
            ..Relay::FINE
        };
        let (url, _accepted) = serve(relay).await;
        let refused = dial_control(to(&url, 1024)).await.unwrap_err();
        assert_eq!(refused, DialError::Refused { status });
        assert_eq!(refused.to_string(), format!("the relay answered {status}"));
    }
}

#[tokio::test]
async fn a_relay_without_the_protocol_or_with_another_speaks_another() {
    for protocol in [None, Some("other.v9")] {
        let relay = Relay {
            protocol,
            ..Relay::FINE
        };
        let (url, _accepted) = serve(relay).await;
        let refused = dial_stream(to(&url, 1024)).await.unwrap_err();
        assert_eq!(refused, DialError::Protocol, "{protocol:?}");
    }
}

#[tokio::test]
async fn a_close_before_the_challenge_is_its_code() {
    let relay = Relay {
        first: First::Close(4429),
        ..Relay::FINE
    };
    let (url, _accepted) = serve(relay).await;
    let refused = dial_control(to(&url, 1024)).await.unwrap_err();
    assert_eq!(refused, DialError::Closed { code: 4429 });
}

#[tokio::test]
async fn anything_but_a_challenge_first_gives_no_socket() {
    for (first, said) in [
        (First::Text("{\"open\":\"x\"}"), "not a challenge"),
        (First::Binary, "a binary frame before the challenge"),
    ] {
        let relay = Relay {
            first,
            ..Relay::FINE
        };
        let (url, _accepted) = serve(relay).await;
        let refused = dial_stream(to(&url, 1024)).await.unwrap_err();
        let DialError::Failed(reason) = refused else {
            panic!("{refused:?}")
        };
        assert!(reason.contains(said), "{reason}");
    }
}
