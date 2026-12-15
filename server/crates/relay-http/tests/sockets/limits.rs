//! Limits over real sockets: machines per account and streams per device (`4429 limited`), the
//! byte budget's one `throttled` notice, and the silence that ends a socket (`1001`).

use super::harness::{Device, Lab, closed, next_binary, next_text, settings};
use futures_util::SinkExt as _;
use relay_domain::{Limits, Rate, Span};
use std::time::Duration;
use tokio_tungstenite::tungstenite::Message;

#[tokio::test]
async fn an_account_past_its_machines_and_a_device_past_its_streams_are_4429() {
    let mut tight = settings();
    tight.limits = Limits {
        streams_per_device: 1,
        machines_per_account: 1,
    };
    let lab = Lab::with(tight, Span::from_secs(1)).await;
    let machine = Device::new(1);
    let _link = lab.link("a", &machine, "desk").await;
    let mut second = lab.proven("/v1/link", "a", &Device::new(2)).await;
    second
        .send(Message::text(super::harness::hello("second")))
        .await
        .unwrap();
    assert_eq!(closed(&mut second).await, (4429, "limited".into()));
    let path = format!("/v1/connect/{}", machine.id());
    let _first = lab.proven(&path, "a", &Device::new(3)).await;
    let mut more = lab.proven(&path, "a", &Device::new(4)).await;
    assert_eq!(closed(&mut more).await, (4429, "limited".into()));
}

#[tokio::test]
async fn a_device_over_its_budget_is_told_once_on_its_link() {
    let mut slow = settings();
    slow.rate = Rate {
        per_second: 64 * 1024,
        burst: 64 * 1024,
    };
    let lab = Lab::with(slow, Span::from_secs(1)).await;
    let (machine, client) = (Device::new(1), Device::new(2));
    let _machine_link = lab.link("a", &machine, "desk").await;
    let mut client_link = lab.link("a", &client, "laptop").await;
    let mut spare = lab.spare("a", &machine).await;
    let mut stream = lab
        .proven(&format!("/v1/connect/{}", machine.id()), "a", &client)
        .await;
    for _ in 0..3 {
        stream
            .send(Message::binary(vec![1u8; 48 * 1024]))
            .await
            .unwrap();
        assert_eq!(next_binary(&mut spare).await.len(), 48 * 1024);
    }
    let notice: serde_json::Value =
        serde_json::from_str(&next_text(&mut client_link).await).unwrap();
    let after = notice["throttled"]["retryAfterMs"].as_u64().unwrap();
    assert!((1..=1000).contains(&after), "{notice}");
    stream
        .send(Message::binary(vec![1u8; 48 * 1024]))
        .await
        .unwrap();
    assert_eq!(next_binary(&mut spare).await.len(), 48 * 1024);
    client_link
        .send(Message::Ping(Vec::new().into()))
        .await
        .unwrap();
    while let Some(frame) = super::harness::next(&mut client_link).await {
        assert!(!matches!(frame, Message::Text(_)), "one notice an episode");
        if matches!(frame, Message::Pong(_)) {
            break;
        }
    }
}

#[tokio::test]
async fn a_socket_silent_past_the_limit_is_closed_1001() {
    let mut quiet = settings();
    quiet.liveness.silence = Span::from_secs(2);
    let lab = Lab::with(quiet, Span::from_secs(1)).await;
    let mut link = lab.link("a", &Device::new(1), "desk").await;
    tokio::time::sleep(Duration::from_millis(2600)).await;
    assert_eq!(closed(&mut link).await, (1001, "silent".into()));
}
