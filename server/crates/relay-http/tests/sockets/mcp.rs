//! MCP resource tokens on the relay (docs/RELAY.md): admitted on `GET /v1/machines`,
//! `GET /v1/computers` and `GET /v1/connect/<device>` (for machines admitting by account), and
//! refused on `/v1/link`, `/v1/log`, `DELETE /v1/computers/<device>` and `PUT /v1/machines/self`;
//! a stream opened with one only from the device of a configured MCP server.

use super::harness::{
    Client, Device, Lab, MCP_SERVER, closed, next, next_binary, next_text, settled,
};
use axum::http::StatusCode;
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use futures_util::SinkExt as _;
use relay_domain::ClientId;
use relay_wire::SUBPROTOCOL;
use tokio_tungstenite::tungstenite::Message;

fn account_hello(name: &str) -> String {
    let noise = URL_SAFE_NO_PAD.encode([9u8; 32]);
    format!(
        r#"{{"hello":{{"name":"{name}","hostname":"{name}.local","version":"0.12.0","platform":"macos","admission":"account","noise":"{noise}"}}}}"#
    )
}

/// A machine of `ada` that admits by the account, on its link with a spare: both sockets.
async fn studio(lab: &Lab, machine: &Device) -> (Client, Client) {
    let mut link = lab.pending("/v1/link", "ada", machine).await;
    link.send(Message::text(account_hello("studio")))
        .await
        .unwrap();
    settled(&mut link).await;
    let mut spare = lab.pending("/v1/stream/spare", "ada", machine).await;
    settled(&mut spare).await;
    (link, spare)
}

/// An access token of `ada` for the MCP resource, held by a client registered at the issuer.
fn mcp_token(lab: &Lab) -> String {
    lab.token_with("ada", |c| {
        c.aud = "https://mcp.example/computer".into();
        c.client_id = ClientId::new("dyn-agent");
    })
}

#[tokio::test]
async fn an_mcp_token_opens_a_stream_only_from_an_mcp_servers_device() {
    let lab = Lab::start().await;
    let (machine, other) = (Device::new(1), Device::new(3));
    let (_link, mut spare) = studio(&lab, &machine).await;
    let path = format!("/v1/connect/{}", machine.id());
    let mut held = lab.as_token(&path, &mcp_token(&lab), &other).await;
    assert_eq!(closed(&mut held).await, (4403, "untrusted".into()));
    // The same device with the account's own token is a client as any, and takes the spare.
    let mut own = lab.pending(&path, "ada", &other).await;
    own.send(Message::binary(vec![6])).await.unwrap();
    assert_eq!(next_binary(&mut spare).await, vec![6]);
}

#[tokio::test]
async fn mcp_token_lists_and_connects_to_account_machines_and_is_refused_elsewhere() {
    let lab = Lab::start().await;
    let machine = Device::new(1);
    let bridge = Device::new(MCP_SERVER);
    let (_link, mut spare) = studio(&lab, &machine).await;
    let mcp = mcp_token(&lab);

    // Allowed: list machines & computers.
    let (status, list) = lab.call("GET", "/v1/machines", &mcp, "").await;
    assert_eq!(status, 200);
    assert_eq!(list[0]["device"], machine.id());
    let (status, body) = lab.call("GET", "/v1/computers", &mcp, "").await;
    assert_eq!(status, 200);
    assert_eq!(body[0]["device"], machine.id());

    // Refused: link, log, delete computer, switch remote.
    assert_eq!(
        lab.dial("/v1/link", Some(&mcp), Some(SUBPROTOCOL))
            .await
            .unwrap_err(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(lab.call("GET", "/v1/log", &mcp, "").await.0, 401);
    assert_eq!(
        lab.call(
            "DELETE",
            &format!("/v1/computers/{}", machine.id()),
            &mcp,
            ""
        )
        .await
        .0,
        401
    );
    assert_eq!(
        lab.call("PUT", "/v1/machines/self", &mcp, r#"{"remote":false}"#)
            .await
            .0,
        401
    );

    // Allowed: connect stream to an account-admitting machine with standard Ed25519 proof.
    let mut ws = lab
        .as_token(&format!("/v1/connect/{}", machine.id()), &mcp, &bridge)
        .await;
    let word = next_text(&mut spare).await;
    assert!(word.contains("member"), "word was {word}");
    ws.send(Message::Binary(vec![7, 8, 9].into()))
        .await
        .unwrap();
    assert_eq!(
        next(&mut spare).await,
        Some(Message::Binary(vec![7, 8, 9].into()))
    );
}
