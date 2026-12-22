//! Enrollment over real sockets: a pending device's `req` passed to every trusted link with its
//! `from`, the first `acc` passed back and the others told `cancel accepted`, `rev` and `done`
//! between the two; a `req` naming another key dropped; an account's fourth request in the
//! window, and any after three refusals by a trusted device, answered `cancel limited` with when
//! to ask again; a new device's own cancels, whatever their reason, blocking nothing; an
//! `acc` for a request past its time answered `cancel timeout`, and an add posted for one past
//! its time refused with the new device told `cancel timeout`. Every kept request is answered
//! `held` first.

use super::book::{device_entry, refusal};
use super::harness::{Client, Device, Lab, next_frame, next_text, settings, settled};
use super::trust::{idle, pending_link, tip};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use futures_util::SinkExt as _;
use relay_domain::{Body, Span};
use serde_json::{Value, json};
use tokio_tungstenite::tungstenite::Message;

fn b64(bytes: &[u8]) -> String {
    URL_SAFE_NO_PAD.encode(bytes)
}

/// The request `rid` of `device`, naming `key`'s public key.
fn req(rid: u8, key: &Device) -> String {
    let sign_pub = key.key().verifying_key().to_bytes();
    let req = json!({
        "rid": b64(&[rid; 16]), "signPub": b64(&sign_pub), "noisePub": b64(&[9; 32]),
        "name": "new", "platform": "linux", "commit": b64(&[7; 32]),
    });
    json!({ "enroll": { "req": req } }).to_string()
}

/// `by`'s accept of the request `rid`.
fn acc(rid: u8, by: &Device) -> String {
    let acc = json!({ "rid": b64(&[rid; 16]), "signer": by.id(), "eph": b64(&[5; 32]), "sig": b64(&[6; 64]) });
    json!({ "enroll": { "acc": acc } }).to_string()
}

/// A cancel of the request `rid` for `reason`.
fn cancel(rid: u8, reason: &str) -> String {
    json!({ "enroll": { "cancel": { "rid": b64(&[rid; 16]), "reason": reason } } }).to_string()
}

async fn say(ws: &mut Client, frame: String) {
    ws.send(Message::text(frame)).await.unwrap();
}

/// The next frame, read as the enrollment step `kind`.
async fn step(ws: &mut Client, kind: &str) -> Value {
    let frame: Value = serde_json::from_str(&next_text(ws).await).unwrap();
    frame["enroll"][kind].clone()
}

/// Two trusted links of `a`, and a pending one of a new device.
async fn three(lab: &Lab) -> (Client, Client, Client, Device) {
    let (one, two, new) = (Device::new(1), Device::new(2), Device::new(3));
    let first = lab.link("a", &one, "one").await;
    let second = lab.link("a", &two, "two").await;
    let mut pending = pending_link(lab, "a", &new).await;
    assert_eq!(tip(&next_frame(&mut pending).await), 2);
    (first, second, pending, new)
}

#[tokio::test]
async fn an_enrollment_passes_between_the_new_device_and_the_first_to_accept() {
    let lab = Lab::start().await;
    let (mut one, mut two, mut new_link, new) = three(&lab).await;
    say(&mut new_link, req(1, &new)).await;
    let held = step(&mut new_link, "held").await;
    assert_eq!(
        (&held["stage"], held["leftMs"].as_u64().unwrap() > 290_000),
        (&json!("waiting"), true)
    );
    for link in [&mut one, &mut two] {
        assert_eq!(step(link, "req").await["from"], new.id());
    }
    say(&mut one, acc(1, &Device::new(1))).await;
    assert_eq!(
        step(&mut new_link, "acc").await["signer"],
        Device::new(1).id()
    );
    assert_eq!(step(&mut two, "cancel").await["reason"], "accepted");
    say(&mut two, acc(1, &Device::new(2))).await;
    assert_eq!(step(&mut two, "cancel").await["reason"], "accepted");
    let rev = json!({ "enroll": { "rev": {
        "rid": b64(&[1; 16]), "eph": b64(&[4; 32]), "pop": b64(&[3; 64]), "entryPop": b64(&[2; 64]),
    } } });
    say(&mut new_link, rev.to_string()).await;
    assert_eq!(step(&mut one, "rev").await["entryPop"], b64(&[2; 64]));
    lab.trust("a", &new).await;
    let done = json!({ "enroll": { "done": { "rid": b64(&[1; 16]), "seq": 3 } } });
    say(&mut one, done.to_string()).await;
    assert_eq!(step(&mut new_link, "done").await["seq"], 3);
}

#[tokio::test]
async fn a_request_naming_another_key_is_dropped_and_the_fourth_is_limited() {
    let lab = Lab::start().await;
    let (mut one, _two, mut new_link, new) = three(&lab).await;
    say(&mut new_link, req(1, &Device::new(8))).await;
    for rid in 2..=5 {
        say(&mut new_link, req(rid, &new)).await;
    }
    for rid in 2..=4 {
        assert_eq!(step(&mut one, "req").await["rid"], b64(&[rid; 16]));
        assert_eq!(step(&mut new_link, "held").await["rid"], b64(&[rid; 16]));
    }
    let limited = step(&mut new_link, "cancel").await;
    assert_eq!(
        (&limited["rid"], &limited["reason"]),
        (&json!(b64(&[5; 16])), &json!("limited"))
    );
    assert!(limited["retryAfterMs"].as_u64().unwrap() > 590_000);
}

#[tokio::test]
async fn three_refusals_block_the_account_s_requests() {
    let mut rules = settings();
    rules.enroll.requests_most = 10;
    rules.enroll.requests_per_device_most = 10;
    let lab = Lab::with(rules, Span::from_secs(1)).await;
    let (mut one, _two, mut new_link, new) = three(&lab).await;
    for (rid, reason) in [(1, "mismatch"), (2, "denied"), (3, "commitment")] {
        say(&mut new_link, req(rid, &new)).await;
        assert_eq!(step(&mut new_link, "held").await["stage"], "waiting");
        assert_eq!(step(&mut one, "req").await["rid"], b64(&[rid; 16]));
        say(&mut one, cancel(rid, reason)).await;
        assert_eq!(step(&mut new_link, "cancel").await["reason"], reason);
    }
    say(&mut new_link, req(4, &new)).await;
    assert_eq!(step(&mut new_link, "cancel").await["reason"], "limited");
}

#[tokio::test]
async fn a_new_device_s_own_cancels_block_nothing() {
    let mut rules = settings();
    rules.enroll.requests_most = 10;
    rules.enroll.requests_per_device_most = 10;
    let lab = Lab::with(rules, Span::from_secs(1)).await;
    let (mut one, _two, mut new_link, new) = three(&lab).await;
    for (rid, reason) in [(1, "mismatch"), (2, "denied"), (3, "commitment")] {
        say(&mut new_link, req(rid, &new)).await;
        assert_eq!(step(&mut new_link, "held").await["stage"], "waiting");
        assert_eq!(step(&mut one, "req").await["rid"], b64(&[rid; 16]));
        say(&mut new_link, cancel(rid, reason)).await;
        // The trusted side is shown the reason as it was sent.
        assert_eq!(step(&mut one, "cancel").await["reason"], reason);
    }
    say(&mut new_link, req(4, &new)).await;
    assert_eq!(step(&mut new_link, "held").await["stage"], "waiting");
}

#[tokio::test]
async fn a_cancel_from_a_pending_device_with_no_part_in_the_request_is_dropped() {
    let lab = Lab::start().await;
    let (mut one, _two, mut new_link, new) = three(&lab).await;
    let mut stranger = pending_link(&lab, "a", &Device::new(4)).await;
    assert_eq!(tip(&next_frame(&mut stranger).await), 2);
    say(&mut new_link, req(1, &new)).await;
    assert_eq!(step(&mut new_link, "held").await["stage"], "waiting");
    step(&mut one, "req").await;
    say(&mut stranger, cancel(1, "user")).await;
    settled(&mut stranger).await;
    say(&mut one, acc(1, &Device::new(1))).await;
    assert_eq!(
        step(&mut new_link, "acc").await["signer"],
        Device::new(1).id()
    );
}

#[tokio::test]
async fn an_accept_after_the_request_s_time_is_answered_timeout() {
    let mut rules = settings();
    rules.enroll.request_ttl = Span::from_secs(1);
    let lab = Lab::with(rules, Span::from_secs(1)).await;
    let (mut one, _two, mut new_link, new) = three(&lab).await;
    say(&mut new_link, req(1, &new)).await;
    assert_eq!(step(&mut one, "req").await["rid"], b64(&[1; 16]));
    idle(&mut one, 1500).await;
    say(&mut one, acc(1, &Device::new(1))).await;
    assert_eq!(step(&mut one, "cancel").await["reason"], "timeout");
}

#[tokio::test]
async fn an_add_posted_past_the_request_s_time_is_refused_and_the_new_device_told() {
    let mut rules = settings();
    rules.enroll.request_ttl = Span::from_secs(1);
    let lab = Lab::with(rules, Span::from_secs(1)).await;
    let (mut one, _two, mut new_link, new) = three(&lab).await;
    say(&mut new_link, req(1, &new)).await;
    step(&mut new_link, "held").await;
    step(&mut one, "req").await;
    say(&mut one, acc(1, &Device::new(1))).await;
    step(&mut new_link, "acc").await;
    let rev = json!({ "enroll": { "rev": {
        "rid": b64(&[1; 16]), "eph": b64(&[4; 32]), "pop": b64(&[3; 64]), "entryPop": b64(&[2; 64]),
    } } });
    say(&mut new_link, rev.to_string()).await;
    step(&mut one, "rev").await;
    idle(&mut new_link, 2100).await;
    let add = lab.book("a", |book| {
        book.next(Body::AddDevice(device_entry(book.log(), new.key())))
    });
    let body = json!({ "entry": b64(add.bytes()), "rid": b64(&[1; 16]) }).to_string();
    let answer = lab.call("POST", "/v1/log", &lab.token("a"), &body).await;
    assert_eq!(answer, refusal(400, "enrollment"));
    assert_eq!(step(&mut new_link, "cancel").await["reason"], "timeout");
}
