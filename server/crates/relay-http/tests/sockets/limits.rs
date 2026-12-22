//! Limits over real sockets: machines per account and streams per device (`4429 limited`), the
//! byte budget's one `throttled` notice, one device's streams and bytes counted in each account
//! apart, the pages an account enrolls at once, and the silence that ends a socket (`1001`).

use super::harness::{
    Client, Device, Lab, PAGE, closed, next_binary, next_text, settings, settled,
};
use super::page::ENROLL;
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

/// The next binary frame of `spare`, `None` when none came in a second.
async fn soon(spare: &mut Client) -> Option<Vec<u8>> {
    tokio::time::timeout(Duration::from_secs(1), next_binary(spare))
        .await
        .ok()
}

#[tokio::test]
async fn a_device_in_two_accounts_spends_neither_s_streams_nor_bytes_on_the_other() {
    let mut tight = settings();
    tight.limits.streams_per_device = 1;
    tight.rate = Rate {
        per_second: 1024,
        burst: 1024,
    };
    let lab = Lab::with(tight, Span::from_secs(1)).await;
    let (first, second, shared) = (Device::new(1), Device::new(2), Device::new(3));
    let _links = (
        lab.link("a", &first, "desk").await,
        lab.link("b", &second, "studio").await,
    );
    let mut spare_a = lab.spare("a", &first).await;
    let mut spare_b = lab.spare("b", &second).await;
    let to_a = format!("/v1/connect/{}", first.id());
    let mut on_a = lab.proven(&to_a, "a", &shared).await;
    // Past its budget in `a`: read again there only half a minute later.
    for sent in [vec![1u8; 32 * 1024], vec![2u8]] {
        on_a.send(Message::binary(sent)).await.unwrap();
    }
    assert_eq!(soon(&mut spare_a).await.map(|b| b.len()), Some(32 * 1024));
    assert_eq!(soon(&mut spare_a).await, None);
    let to_b = format!("/v1/connect/{}", second.id());
    let mut on_b = lab.proven(&to_b, "b", &shared).await;
    on_b.send(Message::binary(vec![3u8])).await.unwrap();
    assert_eq!(soon(&mut spare_b).await, Some(vec![3]));
}

/// An enrolment socket of the page `seed` of `sub`, proven.
async fn enrolling(lab: &Lab, sub: &str, seed: u8) -> Client {
    let (token, page) = (lab.page_token(sub), Device::new(seed));
    lab.page_socket(("/v1/enroll", ENROLL), &token, &page, PAGE)
        .await
}

#[tokio::test]
async fn an_account_past_its_enrolling_pages_is_4429_and_keeps_no_place_from_another() {
    let mut tight = settings();
    tight.limits.machines_per_account = 2;
    // Fewer places than the pages the account opens below.
    tight.connections = 8;
    let lab = Lab::with(tight, Span::from_secs(1)).await;
    let mut first = enrolling(&lab, "a", 10).await;
    let mut second = enrolling(&lab, "a", 11).await;
    settled(&mut first).await;
    settled(&mut second).await;
    for seed in 20..30 {
        let mut more = enrolling(&lab, "a", seed).await;
        assert_eq!(closed(&mut more).await, (4429, "limited".into()));
    }
    // A page held already takes its own place again, never a new one.
    let mut again = enrolling(&lab, "a", 11).await;
    settled(&mut again).await;
    assert_eq!(closed(&mut second).await, (4409, "replaced".into()));
    let mut other = enrolling(&lab, "b", 13).await;
    settled(&mut other).await;
    settled(&mut first).await;
    // A place given back is the account's to use again.
    for ws in [&mut first, &mut other] {
        ws.close(None).await.unwrap();
        while super::harness::next(ws).await.is_some() {}
    }
    let mut next = enrolling(&lab, "a", 14).await;
    settled(&mut next).await;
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
