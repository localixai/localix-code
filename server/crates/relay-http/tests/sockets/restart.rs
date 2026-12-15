//! A restart over real sockets: links told `restarting` within the spread and closed `1012`,
//! spares closed `1012`, new sockets refused `503`, a paired stream left to run until the last
//! phase closes it `1012`, and the relay idle after.

use super::harness::{Device, Lab, closed, next_binary, next_text};
use super::streams::paired;
use futures_util::SinkExt as _;
use relay_http::Phase;
use std::time::Duration;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::http::StatusCode;

#[tokio::test]
async fn a_drain_tells_links_ends_spares_and_leaves_streams_until_the_close() {
    let lab = Lab::start().await;
    let (mut link, mut client, mut stream) = paired(&lab).await;
    let mut spare = lab.spare("a", &Device::new(1)).await;
    lab.relay.enter(Phase::Draining);
    let notice: serde_json::Value = serde_json::from_str(&next_text(&mut link).await).unwrap();
    assert!(
        notice["restarting"]["inMs"].as_u64().unwrap() < 200,
        "{notice}"
    );
    assert_eq!(closed(&mut link).await, (1012, "restarting".into()));
    assert_eq!(closed(&mut spare).await, (1012, "restarting".into()));
    let token = lab.token("a");
    let refused = lab
        .dial("/v1/link", Some(&token), Some("localix-relay.v1"))
        .await
        .err();
    assert_eq!(refused, Some(StatusCode::SERVICE_UNAVAILABLE));
    client.send(Message::binary(vec![5u8; 10])).await.unwrap();
    assert_eq!(next_binary(&mut stream).await, vec![5u8; 10]);
    lab.relay.enter(Phase::Closing);
    assert_eq!(closed(&mut client).await, (1012, "restarting".into()));
    assert_eq!(closed(&mut stream).await, (1012, "restarting".into()));
    tokio::time::timeout(Duration::from_secs(5), lab.relay.idle())
        .await
        .unwrap();
}
