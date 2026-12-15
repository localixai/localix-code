//! Presence over real sockets: `4404 offline` for a machine of the log away, a dial of an id the
//! device does not hold and a spare with no link; `4403 untrusted` alike for another account's
//! machine and one never seen; a newer link replacing the older (`4409`); and `GET /v1/machines`
//! listing an account's machines alone.

use super::harness::{Device, Lab, closed};
use futures_util::SinkExt as _;
use tokio_tungstenite::tungstenite::Message;

/// `GET /v1/machines` with `sub`'s token: the status and the parsed body.
async fn machines(lab: &Lab, sub: &str) -> (u16, serde_json::Value) {
    lab.call("GET", "/v1/machines", &lab.token(sub), "").await
}

#[tokio::test]
async fn a_machine_away_is_4404_and_one_outside_the_log_another_account_s_too_4403() {
    let lab = Lab::start().await;
    let (mine, theirs, never) = (Device::new(1), Device::new(3), Device::new(4));
    lab.trust("a", &mine).await;
    let _link = lab.link("b", &theirs, "theirs").await;
    for (target, code, reason) in [
        (&mine, 4404, "offline"),
        (&theirs, 4403, "untrusted"),
        (&never, 4403, "untrusted"),
    ] {
        let mut client = lab
            .proven(
                &format!("/v1/connect/{}", target.id()),
                "a",
                &Device::new(2),
            )
            .await;
        assert_eq!(closed(&mut client).await, (code, reason.into()));
    }
}

#[tokio::test]
async fn a_dial_of_an_id_not_held_and_a_spare_with_no_link_are_4404() {
    let lab = Lab::start().await;
    let machine = Device::new(1);
    let mut spare = lab.proven("/v1/stream/spare", "a", &machine).await;
    assert_eq!(closed(&mut spare).await, (4404, "offline".into()));
    let _link = lab.link("a", &machine, "desk").await;
    let mut stray = lab
        .proven("/v1/stream/0123456789abcdef0123456789abcdef", "a", &machine)
        .await;
    assert_eq!(closed(&mut stray).await, (4404, "offline".into()));
}

#[tokio::test]
async fn a_newer_link_of_a_device_replaces_the_older_4409() {
    let lab = Lab::start().await;
    let machine = Device::new(1);
    let mut old = lab.link("a", &machine, "desk").await;
    let _new = lab.link("a", &machine, "desk-again").await;
    assert_eq!(closed(&mut old).await, (4409, "replaced".into()));
    let (status, list) = machines(&lab, "a").await;
    assert_eq!(status, 200);
    assert_eq!(list.as_array().unwrap().len(), 1);
    assert_eq!(list[0]["name"], "desk-again");
}

#[tokio::test]
async fn machines_lists_an_account_s_own_with_every_field() {
    let lab = Lab::start().await;
    let (one, two, other) = (Device::new(1), Device::new(2), Device::new(3));
    let _links = (
        lab.link("a", &one, "one").await,
        lab.link("a", &two, "two").await,
        lab.link("b", &other, "other").await,
    );
    let (_, mine) = machines(&lab, "a").await;
    let mut devices: Vec<&str> = mine
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["device"].as_str().unwrap())
        .collect();
    devices.sort_unstable();
    let mut expected = [one.id(), two.id()];
    expected.sort_unstable();
    assert_eq!(devices, expected);
    let first = &mine[0];
    for field in ["device", "name", "hostname", "version", "noise", "since"] {
        assert!(!first[field].is_null(), "{field}");
    }
    assert_eq!(
        first["noise"],
        "CQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQk"
    );
    let (_, theirs) = machines(&lab, "b").await;
    assert_eq!(theirs.as_array().unwrap().len(), 1);
    let (_, nobody) = machines(&lab, "c").await;
    assert_eq!(nobody, serde_json::json!([]));
}

#[tokio::test]
async fn a_hello_that_cannot_be_read_closes_the_link_1007() {
    let lab = Lab::start().await;
    let mut link = lab.proven("/v1/link", "a", &Device::new(1)).await;
    link.send(Message::text(r#"{"hello":{"name":""}}"#))
        .await
        .unwrap();
    assert_eq!(closed(&mut link).await, (1007, "bad hello".into()));
}
