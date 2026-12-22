//! A page's enrolment socket (docs/RELAY.md, "Pages"): its `req` passed to the account's trusted
//! links with its `from`, the `acc` back, its `rev` to the accepter and the `done` back, then
//! `1000`; a step not its own, out of turn, a second request or a binary frame closes it
//! `4400 enroll`; a page gone with its request in flight cancels nothing, and a new socket with
//! the same `req` is told `held` and the `acc` it missed; a `rev` not sent in time is `cancel
//! timeout` on both sides; a newer socket of the page takes the older one's place, closed `4409`.

use super::harness::{Client, Device, Lab, PAGE, closed, next_text, settings, settled};
use super::page::ENROLL;
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use futures_util::SinkExt as _;
use relay_domain::Span;
use serde_json::{Value, json};
use tokio_tungstenite::tungstenite::Message;

fn b64(bytes: &[u8]) -> String {
    URL_SAFE_NO_PAD.encode(bytes)
}

fn rid() -> String {
    b64(&[1; 16])
}

/// The page's request, naming `key`.
fn req(key: &Device) -> String {
    let sign_pub = key.key().verifying_key().to_bytes();
    let req = json!({
        "rid": rid(), "signPub": b64(&sign_pub), "noisePub": b64(&[9; 32]),
        "name": "Chrome", "platform": "browser", "commit": b64(&[7; 32]),
    });
    json!({ "enroll": { "req": req } }).to_string()
}

fn acc(by: &Device) -> String {
    let acc =
        json!({ "rid": rid(), "signer": by.id(), "eph": b64(&[5; 32]), "sig": b64(&[6; 64]) });
    json!({ "enroll": { "acc": acc } }).to_string()
}

fn rev() -> String {
    let rev = json!({ "rid": rid(), "eph": b64(&[4; 32]), "pop": b64(&[3; 64]), "entryPop": b64(&[2; 64]) });
    json!({ "enroll": { "rev": rev } }).to_string()
}

async fn say(ws: &mut Client, frame: String) {
    ws.send(Message::text(frame)).await.unwrap();
}

/// The next frame read as the step `kind`.
async fn step(ws: &mut Client, kind: &str) -> Value {
    let frame: Value = serde_json::from_str(&next_text(ws).await).unwrap();
    frame["enroll"][kind].clone()
}

/// A frame a page sends, made for the page's key.
type Said = fn(&Device) -> String;

/// A trusted machine of `a` on its link, and a page's enrolment socket, proven.
async fn both(lab: &Lab, page: &Device) -> (Client, Client) {
    let link = lab.link("a", &Device::new(1), "desk").await;
    let token = lab.page_token("a");
    let ws = lab
        .page_socket(("/v1/enroll", ENROLL), &token, page, PAGE)
        .await;
    (link, ws)
}

#[tokio::test]
async fn a_pages_enrolment_passes_to_the_accepter_and_ends_1000_on_done() {
    let lab = Lab::start().await;
    let page = Device::new(5);
    let (mut link, mut ws) = both(&lab, &page).await;
    say(&mut ws, req(&page)).await;
    assert_eq!(step(&mut ws, "held").await["stage"], "waiting");
    assert_eq!(step(&mut link, "req").await["from"], page.id());
    say(&mut link, acc(&Device::new(1))).await;
    assert_eq!(step(&mut ws, "acc").await["signer"], Device::new(1).id());
    say(&mut ws, rev()).await;
    assert_eq!(step(&mut link, "rev").await["entryPop"], b64(&[2; 64]));
    lab.trust("a", &page).await;
    let done = json!({ "enroll": { "done": { "rid": rid(), "seq": 2 } } });
    say(&mut link, done.to_string()).await;
    assert_eq!(step(&mut ws, "done").await["seq"], 2);
    assert_eq!(closed(&mut ws).await, (1000, String::new()));
}

#[tokio::test]
async fn a_step_not_the_pages_or_out_of_turn_closes_4400_enroll() {
    let lab = Lab::start().await;
    let page = Device::new(5);
    let cases: [(Said, bool); 3] = [
        (|_| rev(), false),
        (req, true),
        (|_| acc(&Device::new(5)), true),
    ];
    for (frame, after_req) in cases {
        let (_link, mut ws) = both(&lab, &page).await;
        if after_req {
            say(&mut ws, req(&page)).await;
        }
        say(&mut ws, frame(&page)).await;
        assert_eq!(closed(&mut ws).await, (4400, "enroll".into()));
    }
    let (_link, mut ws) = both(&lab, &page).await;
    ws.send(Message::binary(vec![1])).await.unwrap();
    assert_eq!(closed(&mut ws).await, (4400, "enroll".into()));
    let (_link, mut ws) = both(&lab, &page).await;
    say(&mut ws, req(&Device::new(6))).await;
    assert_eq!(closed(&mut ws).await, (4400, "enroll".into()));
}

#[tokio::test]
async fn a_page_gone_with_its_request_in_flight_resumes_it_on_a_new_socket() {
    let lab = Lab::start().await;
    let page = Device::new(5);
    let (mut link, mut ws) = both(&lab, &page).await;
    say(&mut ws, req(&page)).await;
    step(&mut ws, "held").await;
    step(&mut link, "req").await;
    say(&mut link, acc(&Device::new(1))).await;
    step(&mut ws, "acc").await;
    ws.send(Message::Close(None)).await.unwrap();
    let token = lab.page_token("a");
    let mut again = lab
        .page_socket(("/v1/enroll", ENROLL), &token, &page, PAGE)
        .await;
    say(&mut again, req(&page)).await;
    let held = step(&mut again, "held").await;
    assert_eq!(held["stage"], "accepted");
    assert!(held["leftMs"].as_u64().unwrap() <= 60_000);
    assert_eq!(step(&mut again, "acc").await["signer"], Device::new(1).id());
    say(&mut again, rev()).await;
    assert_eq!(step(&mut link, "rev").await["entryPop"], b64(&[2; 64]));
}

#[tokio::test]
async fn a_newer_socket_of_the_page_closes_the_older_4409_replaced() {
    let lab = Lab::start().await;
    let page = Device::new(5);
    let (_link, mut first) = both(&lab, &page).await;
    settled(&mut first).await;
    let token = lab.page_token("a");
    let mut second = lab
        .page_socket(("/v1/enroll", ENROLL), &token, &page, PAGE)
        .await;
    settled(&mut second).await;
    assert_eq!(closed(&mut first).await, (4409, "replaced".into()));
    // The older one's end leaves the newer its place: the page's steps still come to it.
    say(&mut second, req(&page)).await;
    assert_eq!(step(&mut second, "held").await["stage"], "waiting");
}

#[tokio::test]
async fn a_rev_not_sent_in_time_is_cancel_timeout_on_both_sides() {
    let mut quick = settings();
    quick.enroll.reveal = Span::from_millis(300);
    let lab = Lab::with(quick, Span::from_secs(1)).await;
    let page = Device::new(5);
    let (mut link, mut ws) = both(&lab, &page).await;
    say(&mut ws, req(&page)).await;
    step(&mut ws, "held").await;
    step(&mut link, "req").await;
    say(&mut link, acc(&Device::new(1))).await;
    step(&mut ws, "acc").await;
    assert_eq!(step(&mut ws, "cancel").await["reason"], "timeout");
    assert_eq!(closed(&mut ws).await, (1000, String::new()));
    assert_eq!(step(&mut link, "cancel").await["reason"], "timeout");
}

#[tokio::test]
async fn a_drain_closes_a_page_enrolment_socket_1012() {
    let lab = Lab::start().await;
    let page = Device::new(5);
    let (_link, mut ws) = both(&lab, &page).await;
    lab.relay.enter(relay_http::Phase::Draining);
    assert_eq!(closed(&mut ws).await, (1012, "restarting".into()));
}
