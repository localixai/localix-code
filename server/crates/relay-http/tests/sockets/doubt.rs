//! An entry written whose answer went astray (docs/RELAY.md, "Trust log"): a removal is held to
//! once the log has it, its device's sockets ended `4410` and the tip told to every link, whether
//! the store's answer was lost, the log could not be read back at once, the entry came to the log
//! only after it was read back, or the device that posted it was gone before the answer came.

use super::harness::{Client, Device, Lab, PATH, closed, next_frame};
use super::store::{Fault, Faulty};
use super::trust::tip;
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use relay_crypto::Ed25519Sha256;
use relay_domain::{Body, Entry, KeyId};
use std::sync::Arc;
use tokio::io::AsyncWriteExt as _;

/// The links of the devices 1 and 2 of `a`, and the entry that removes 2.
async fn two(lab: &Lab) -> (Client, Client, Entry) {
    let (one, other) = (Device::new(1), Device::new(2));
    let mut first = lab.link("a", &one, "desk").await;
    let second = lab.link("a", &other, "laptop").await;
    assert_eq!(tip(&next_frame(&mut first).await), 2);
    let gone = KeyId::of_key(&Ed25519Sha256, &other.key().verifying_key().to_bytes());
    let removal = lab.book("a", |book| book.next(Body::Remove(gone)));
    (first, second, removal)
}

/// The removal is held to: the device's link ended, the other told the tip.
async fn removed(first: &mut Client, second: &mut Client) {
    assert_eq!(closed(second).await, (4410, "removed".into()));
    assert_eq!(tip(&next_frame(first).await), 3);
}

#[tokio::test]
async fn a_removal_whose_answer_was_lost_is_201_and_ends_the_device_s_link() {
    let store = Arc::new(Faulty::default());
    let lab = Lab::over(&store).await;
    let (mut first, mut second, removal) = two(&lab).await;
    store.fail(Fault::Lost);
    let (status, answer) = lab.append("a", &removal).await;
    assert_eq!((status, &answer["seq"]), (201, &serde_json::json!(3)));
    removed(&mut first, &mut second).await;
}

#[tokio::test]
async fn a_removal_in_doubt_is_held_to_once_the_log_is_read_again() {
    let store = Arc::new(Faulty::default());
    let lab = Lab::over(&store).await;
    let (mut first, mut second, removal) = two(&lab).await;
    store.fail(Fault::LostAndBlind);
    assert_eq!(lab.append("a", &removal).await.0, 503);
    store.mend();
    // The post again: the log holds it, and says so.
    assert_eq!(lab.append("a", &removal).await.0, 409);
    removed(&mut first, &mut second).await;
}

#[tokio::test]
async fn a_removal_in_doubt_is_held_to_by_any_read_of_the_log() {
    let store = Arc::new(Faulty::default());
    let lab = Lab::over(&store).await;
    let (mut first, mut second, removal) = two(&lab).await;
    store.fail(Fault::LostAndBlind);
    assert_eq!(lab.append("a", &removal).await.0, 503);
    store.mend();
    let token = lab.token("a");
    let (status, page) = lab.call("GET", "/v1/log?after=2", &token, "").await;
    assert_eq!((status, &page["seq"]), (200, &serde_json::json!(3)));
    assert_eq!(page["entries"].as_array().unwrap().len(), 1);
    removed(&mut first, &mut second).await;
}

#[tokio::test]
async fn a_removal_that_comes_after_the_log_was_read_back_is_held_to_by_the_next_entry_posted() {
    let store = Arc::new(Faulty::default());
    let lab = Lab::over(&store).await;
    let (mut first, mut second, removal) = two(&lab).await;
    store.fail(Fault::Late);
    assert_eq!(lab.append("a", &removal).await.0, 503);
    let token = lab.token("a");
    let (_, page) = lab.call("GET", "/v1/log?after=0", &token, "").await;
    assert_eq!(page["seq"], serde_json::json!(2), "not in the log yet");
    assert_eq!(tip(&next_frame(&mut first).await), 2);
    store.land().await;
    let (status, answer) = lab.append("a", &removal).await;
    assert_eq!((status, &answer["seq"]), (409, &serde_json::json!(3)));
    removed(&mut first, &mut second).await;
}

#[tokio::test]
async fn a_removal_is_held_to_though_the_device_that_posted_it_is_gone() {
    let store = Arc::new(Faulty::default());
    let lab = Lab::over(&store).await;
    let (mut first, mut second, removal) = two(&lab).await;
    store.fail(Fault::Held);
    let mut post = tokio::net::TcpStream::connect(("127.0.0.1", lab.port))
        .await
        .unwrap();
    let entry = URL_SAFE_NO_PAD.encode(removal.bytes());
    let body = format!(r#"{{"entry":"{entry}"}}"#);
    let request = format!(
        "POST {PATH}/v1/log HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
        lab.token("a"),
        body.len()
    );
    post.write_all(request.as_bytes()).await.unwrap();
    store.written.notified().await;
    drop(post);
    // Time for the relay to see the connection closed.
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    store.answer.notify_one();
    removed(&mut first, &mut second).await;
}
