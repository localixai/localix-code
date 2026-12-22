//! Guests over real sockets (docs/RELAY.md, "Guests"): a machine names an invite's nameplate on
//! its link and a guest with no token is routed to it once; the machine withdraws it and nothing
//! is routed; a guest reaches a machine on its link by its device id, and one away is `4404
//! offline`; the subprotocol is still required; and guests of one address on one machine leave
//! another machine's places alone.

use super::harness::{Client, Device, Lab, closed, next_binary, next_text, settings, settled};
use futures_util::SinkExt as _;
use relay_domain::Span;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::http::StatusCode;

const PROTOCOL: Option<&str> = Some("localix-relay.v2");
const PLATE: &str = "0121137c3eb14b8d52a51d92c8b59e12";

/// A guest's socket on `path`, upgraded with no token.
async fn guest(lab: &Lab, path: &str) -> Client {
    lab.dial(path, None, PROTOCOL).await.unwrap()
}

/// The machine of `sub` dials the stream its link was just asked for.
async fn answered(lab: &Lab, link: &mut Client, (sub, machine): (&str, &Device)) -> Client {
    let open: serde_json::Value = serde_json::from_str(&next_text(link).await).unwrap();
    let id = open["open"].as_str().unwrap();
    lab.proven(&format!("/v1/stream/{id}"), sub, machine).await
}

/// A machine of `a` on its link that holds an invite under `PLATE`.
async fn holding(lab: &Lab, machine: &Device) -> Client {
    let mut link = lab.link("a", machine, "desk").await;
    let hold = format!(r#"{{"pairing":{{"expiresInMs":600000,"nameplate":"{PLATE}"}}}}"#);
    link.send(Message::text(hold)).await.unwrap();
    settled(&mut link).await;
    link
}

#[tokio::test]
async fn a_guest_pairs_once_on_a_held_nameplate() {
    let lab = Lab::start().await;
    let machine = Device::new(1);
    let mut link = holding(&lab, &machine).await;
    let mut pairing = guest(&lab, &format!("/v1/pair/{PLATE}")).await;
    let mut stream = answered(&lab, &mut link, ("a", &machine)).await;
    pairing.send(Message::binary(vec![2, 7])).await.unwrap();
    assert_eq!(next_binary(&mut stream).await, vec![2, 7]);
    stream.send(Message::binary(vec![9])).await.unwrap();
    assert_eq!(next_binary(&mut pairing).await, vec![9]);
    let mut again = guest(&lab, &format!("/v1/pair/{PLATE}")).await;
    assert_eq!(closed(&mut again).await, (4404, "no_pairing".into()));
}

#[tokio::test]
async fn a_withdrawn_or_unknown_nameplate_routes_nothing() {
    let lab = Lab::start().await;
    let machine = Device::new(1);
    let mut link = holding(&lab, &machine).await;
    link.send(Message::text(format!(r#"{{"paired":"{PLATE}"}}"#)))
        .await
        .unwrap();
    settled(&mut link).await;
    let mut withdrawn = guest(&lab, &format!("/v1/pair/{PLATE}")).await;
    assert_eq!(closed(&mut withdrawn).await, (4404, "no_pairing".into()));
    let other = "f".repeat(32);
    let mut unknown = guest(&lab, &format!("/v1/pair/{other}")).await;
    assert_eq!(closed(&mut unknown).await, (4404, "no_pairing".into()));
}

#[tokio::test]
async fn a_guest_reaches_a_machine_on_its_link_by_its_id() {
    let lab = Lab::start().await;
    let machine = Device::new(1);
    let mut link = lab.link("a", &machine, "desk").await;
    let mut reaching = guest(&lab, &format!("/v1/reach/{}", machine.id())).await;
    let mut stream = answered(&lab, &mut link, ("a", &machine)).await;
    reaching.send(Message::binary(vec![1])).await.unwrap();
    assert_eq!(next_binary(&mut stream).await, vec![1]);
    let away = Device::new(3);
    let mut offline = guest(&lab, &format!("/v1/reach/{}", away.id())).await;
    assert_eq!(closed(&mut offline).await, (4404, "offline".into()));
}

#[tokio::test]
async fn a_guest_still_offers_the_subprotocol_and_names_a_well_formed_path() {
    let lab = Lab::start().await;
    let machine = Device::new(1);
    let path = format!("/v1/reach/{}", machine.id());
    assert_eq!(
        lab.dial(&path, None, None).await.err(),
        Some(StatusCode::UPGRADE_REQUIRED)
    );
    for bad in ["/v1/pair/short", "/v1/reach/XYZ"] {
        assert_eq!(
            lab.dial(bad, None, PROTOCOL).await.err(),
            Some(StatusCode::NOT_FOUND),
            "{bad}"
        );
    }
}

#[tokio::test]
async fn a_guest_s_streams_count_on_each_machine_apart() {
    let mut tight = settings();
    tight.limits.streams_per_device = 1;
    let lab = Lab::with(tight, Span::from_secs(1)).await;
    let (first, second) = (Device::new(1), Device::new(2));
    let mut link_a = lab.link("a", &first, "desk").await;
    let mut link_b = lab.link("b", &second, "studio").await;
    let to_first = format!("/v1/reach/{}", first.id());
    let _held = guest(&lab, &to_first).await;
    let _served = answered(&lab, &mut link_a, ("a", &first)).await;
    // Every guest here is of one address, as all are to a relay whose proxy hides them.
    let mut reaching = guest(&lab, &format!("/v1/reach/{}", second.id())).await;
    let mut stream = answered(&lab, &mut link_b, ("b", &second)).await;
    reaching.send(Message::binary(vec![4])).await.unwrap();
    assert_eq!(next_binary(&mut stream).await, vec![4]);
    let mut more = guest(&lab, &to_first).await;
    assert_eq!(closed(&mut more).await, (4429, "limited".into()));
}
