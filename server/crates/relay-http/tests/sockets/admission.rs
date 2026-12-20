//! Admission over real sockets: the subprotocol (`426`), the bearer token and each claim (`401`),
//! the proof bound to the key, the origin and the token, and its deadline (`4403 proof`).

use super::harness::{Device, ISSUER, Lab, closed, next_text};
use futures_util::SinkExt as _;
use relay_domain::{ClientId, Timestamp};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::http::StatusCode;

const PROTOCOL: Option<&str> = Some("localix-relay.v2");

#[tokio::test]
async fn a_socket_without_the_subprotocol_is_426() {
    let lab = Lab::start().await;
    let token = lab.token("a");
    // None, the version before, and another: each is 426.
    for protocol in [None, Some("localix-relay.v1"), Some("chat")] {
        let refused = lab.dial("/v1/link", Some(&token), protocol).await.err();
        assert_eq!(refused, Some(StatusCode::UPGRADE_REQUIRED), "{protocol:?}");
    }
}

#[tokio::test]
async fn a_missing_or_refused_token_is_401() {
    let lab = Lab::start().await;
    let other = Lab::stranger().await;
    let tokens = [
        String::from("not.a.token"),
        lab.token_with("a", |c| c.aud = "https://other.example".into()),
        lab.token_with("a", |c| c.aud = ISSUER.into()),
        lab.token_with("a", |c| c.iss = "https://other.example".into()),
        lab.token_with("a", |c| c.client_id = ClientId::new("web")),
        lab.token_with("a", |c| c.exp = Timestamp::from_secs(c.iat.secs() - 1)),
        other.token_with("a", |c| c.aud.clone_from(&lab.origin)),
    ];
    assert_eq!(
        lab.dial("/v1/link", None, PROTOCOL).await.err(),
        Some(StatusCode::UNAUTHORIZED)
    );
    for (i, token) in tokens.iter().enumerate() {
        let refused = lab.dial("/v1/link", Some(token), PROTOCOL).await.err();
        assert_eq!(refused, Some(StatusCode::UNAUTHORIZED), "token {i}");
    }
}

/// Proofs that must not pass, each made for the `challenge` received with `token`.
fn wrong_proof(case: usize, lab: &Lab, challenge: &str, token: &str) -> String {
    let (device, other) = (Device::new(1), Device::new(2));
    match case {
        0 => device.prove("https://relay.example", challenge, token),
        1 => device.prove(&lab.origin, challenge, &lab.token("b")),
        2 => swap_key(
            &device.prove(&lab.origin, challenge, token),
            &other.prove(&lab.origin, challenge, token),
        ),
        _ => String::from(r#"{"proof":{"key":"AA","sig":"AA"}}"#),
    }
}

/// `proof` with the key of `other`'s proof.
fn swap_key(proof: &str, other: &str) -> String {
    let key = |p: &str| {
        p.split("\"key\":\"")
            .nth(1)
            .and_then(|r| r.split('"').next())
            .unwrap_or_default()
            .to_owned()
    };
    proof.replace(&key(proof), &key(other))
}

#[tokio::test]
async fn a_proof_for_another_origin_token_or_key_is_closed_4403() {
    let lab = Lab::start().await;
    let token = lab.token("a");
    for case in 0..4 {
        let mut ws = lab.dial("/v1/link", Some(&token), PROTOCOL).await.unwrap();
        let challenge = next_text(&mut ws).await;
        ws.send(Message::text(wrong_proof(case, &lab, &challenge, &token)))
            .await
            .unwrap();
        assert_eq!(closed(&mut ws).await, (4403, "proof".into()), "case {case}");
    }
}

#[tokio::test]
async fn a_proof_that_comes_late_or_not_as_text_is_closed_4403() {
    let lab = Lab::start().await;
    let token = lab.token("a");
    let mut slow = lab.dial("/v1/link", Some(&token), PROTOCOL).await.unwrap();
    let _challenge = next_text(&mut slow).await;
    assert_eq!(closed(&mut slow).await, (4403, "proof".into()));
    let mut binary = lab.dial("/v1/link", Some(&token), PROTOCOL).await.unwrap();
    let _challenge = next_text(&mut binary).await;
    binary.send(Message::binary(vec![1, 2, 3])).await.unwrap();
    assert_eq!(closed(&mut binary).await, (4403, "proof".into()));
}

#[tokio::test]
async fn an_id_that_cannot_be_one_and_a_path_outside_the_address_are_404() {
    let lab = Lab::start().await;
    let token = lab.token("a");
    let bad = ["/v1/stream/bad!id", "/v1/connect/NOTHEX", "/v1/nothing"];
    for path in bad {
        assert_eq!(
            lab.dial(path, Some(&token), PROTOCOL).await.err(),
            Some(StatusCode::NOT_FOUND),
            "{path}"
        );
    }
    for whole in ["/v1/link", "/relayx/v1/link", "/", "/relay"] {
        assert_eq!(
            lab.dial_whole(whole, Some(&token), PROTOCOL).await.err(),
            Some(StatusCode::NOT_FOUND),
            "{whole}: outside the relay's path"
        );
    }
}
