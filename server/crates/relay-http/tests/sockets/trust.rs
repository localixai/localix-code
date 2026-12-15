//! Admission by the trust log over real sockets: a pending device linked but unlisted and `4403`
//! both ways until an entry adds it, which its open link sees at once; `remove` ending every
//! socket of the device `4410`; `auth` moving a link's deadline, and `4401` for another's token
//! and for a deadline that passes.

use super::harness::{Client, Device, Lab, closed, hello, next_frame, next_text, settled};
use futures_util::SinkExt as _;
use relay_application::Clock as _;
use relay_crypto::{Ed25519Sha256, SystemClock};
use relay_domain::Timestamp;
use relay_domain::{Body, KeyId};
use tokio_tungstenite::tungstenite::Message;

/// A link of `device` of `sub`, as the log has it, after its `hello`.
pub(crate) async fn pending_link(lab: &Lab, sub: &str, device: &Device) -> Client {
    let mut ws = lab.pending("/v1/link", sub, device).await;
    ws.send(Message::text(hello("new"))).await.unwrap();
    ws
}

/// The `seq` of a `{"log":{"seq","head"}}` frame.
pub(crate) fn tip(frame: &str) -> u64 {
    let value: serde_json::Value = serde_json::from_str(frame).unwrap();
    assert_eq!(value["log"]["head"].as_str().unwrap().len(), 64);
    value["log"]["seq"].as_u64().unwrap()
}

/// Keeps `ws` answering the relay's pings for `millis`.
pub(crate) async fn idle(ws: &mut Client, millis: u64) {
    let end = tokio::time::Instant::now() + std::time::Duration::from_millis(millis);
    while tokio::time::Instant::now() < end {
        settled(ws).await;
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    }
}

/// The devices `GET /v1/machines` lists for `sub`.
async fn listed(lab: &Lab, sub: &str) -> Vec<String> {
    let (status, list) = lab.call("GET", "/v1/machines", &lab.token(sub), "").await;
    assert_eq!(status, 200);
    let list = list.as_array().unwrap().iter();
    list.map(|m| m["device"].as_str().unwrap().to_owned())
        .collect()
}

/// A connect of `from` to `to`, both of `a`, as the log has them.
async fn connect(lab: &Lab, from: &Device, to: &Device) -> Client {
    lab.pending(&format!("/v1/connect/{}", to.id()), "a", from)
        .await
}

#[tokio::test]
async fn a_pending_device_is_unlisted_and_4403_both_ways_until_an_entry_adds_it() {
    let lab = Lab::start().await;
    let (a, n) = (Device::new(1), Device::new(2));
    let mut link_a = lab.link("a", &a, "desk").await;
    let mut link_n = pending_link(&lab, "a", &n).await;
    assert_eq!(tip(&next_frame(&mut link_n).await), 1);
    assert_eq!(listed(&lab, "a").await, [a.id()]);
    for (from, to) in [(&n, &a), (&a, &n)] {
        let mut refused = connect(&lab, from, to).await;
        assert_eq!(closed(&mut refused).await, (4403, "untrusted".into()));
    }
    lab.trust("a", &n).await;
    assert_eq!(tip(&next_frame(&mut link_n).await), 2);
    assert_eq!(tip(&next_frame(&mut link_a).await), 2);
    let mut both = [a.id(), n.id()];
    both.sort_unstable();
    assert_eq!(listed(&lab, "a").await, both);
    let _client = connect(&lab, &a, &n).await;
    let open: serde_json::Value = serde_json::from_str(&next_text(&mut link_n).await).unwrap();
    assert_eq!(open["open"].as_str().unwrap().len(), 32);
}

#[tokio::test]
async fn a_removed_device_s_link_and_streams_end_4410_and_it_comes_back_pending() {
    let lab = Lab::start().await;
    let (machine, laptop) = (Device::new(1), Device::new(2));
    let mut machine_link = lab.link("a", &machine, "desk").await;
    let mut laptop_link = lab.link("a", &laptop, "laptop").await;
    let mut client = lab
        .proven(&format!("/v1/connect/{}", machine.id()), "a", &laptop)
        .await;
    let open: serde_json::Value =
        serde_json::from_str(&next_text(&mut machine_link).await).unwrap();
    let path = format!("/v1/stream/{}", open["open"].as_str().unwrap());
    let mut stream = lab.proven(&path, "a", &machine).await;
    settled(&mut stream).await;
    let mut spare = lab.proven("/v1/stream/spare", "a", &laptop).await;
    settled(&mut spare).await;
    let gone = KeyId::of_key(&Ed25519Sha256, &laptop.key().verifying_key().to_bytes());
    assert_eq!(lab.append_body("a", Body::Remove(gone)).await.0, 201);
    assert_eq!(closed(&mut laptop_link).await, (4410, "removed".into()));
    assert_eq!(closed(&mut client).await, (4410, "removed".into()));
    // Its link going lets the spare go too, still as a removal.
    assert_eq!(closed(&mut spare).await, (4410, "removed".into()));
    assert_eq!(closed(&mut stream).await, (1000, String::new()));
    let mut back = pending_link(&lab, "a", &laptop).await;
    assert_eq!(tip(&next_frame(&mut back).await), 3);
    let mut refused = connect(&lab, &laptop, &machine).await;
    assert_eq!(closed(&mut refused).await, (4403, "untrusted".into()));
}

#[tokio::test]
async fn auth_moves_the_link_s_deadline_and_another_account_s_token_ends_it_4401_token() {
    let lab = Lab::start().await;
    let a = Device::new(1);
    lab.trust("a", &a).await;
    // Long enough for the setup below on a busy runner; the link outlives it below.
    let short = lab.token_with("a", |c| c.exp = Timestamp::from_secs(c.iat.secs() + 5));
    let mut link = lab.as_token("/v1/link", &short, &a).await;
    link.send(Message::text(hello("desk"))).await.unwrap();
    let longer = lab.token("a");
    let auth = format!(r#"{{"auth":"{longer}"}}"#);
    link.send(Message::text(auth)).await.unwrap();
    let ok: serde_json::Value = serde_json::from_str(&next_text(&mut link).await).unwrap();
    let now = SystemClock.now().secs();
    assert!(ok["authOk"]["exp"].as_u64().unwrap() >= now + 590);
    // Past the short token's exp: the link lives on by the longer one.
    idle(&mut link, 6000).await;
    let theirs = format!(r#"{{"auth":"{}"}}"#, lab.token("b"));
    link.send(Message::text(theirs)).await.unwrap();
    assert_eq!(closed(&mut link).await, (4401, "token".into()));
}

#[tokio::test]
async fn a_link_and_its_stream_end_4401_expired_at_the_token_s_exp() {
    let lab = Lab::start().await;
    let (machine, laptop) = (Device::new(1), Device::new(2));
    lab.trust("a", &machine).await;
    lab.trust("a", &laptop).await;
    // Long enough for the setup below on a busy runner; the closes come when it runs out.
    let short = lab.token_with("a", |c| c.exp = Timestamp::from_secs(c.iat.secs() + 5));
    let mut link = lab.as_token("/v1/link", &short, &machine).await;
    link.send(Message::text(hello("desk"))).await.unwrap();
    // The hello taken: the machine is online before a client asks for it.
    settled(&mut link).await;
    let mut stream = lab.as_token("/v1/stream/spare", &short, &machine).await;
    settled(&mut stream).await;
    let mut client = connect(&lab, &laptop, &machine).await;
    settled(&mut client).await;
    assert_eq!(closed(&mut link).await, (4401, "expired".into()));
    assert_eq!(closed(&mut stream).await, (4401, "expired".into()));
    // Read last, after its pings piled up unanswered: its code still arrives, since the relay
    // holds the connection until the close is answered (socket.rs, `close`).
    assert_eq!(closed(&mut client).await, (1000, String::new()));
}
