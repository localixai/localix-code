//! A page at the relay (Localix Code's own, docs/link.md "A browser"), with no daemon: what its token may
//! reach, the origins it is served from, a ticket's single use, purpose, origin and life, and
//! what an enrolment socket carries. A machine reached and a page enrolled with a running daemon
//! are the link cases' (`crates/localixd/tests/link/web.rs`).
#![allow(
    clippy::expect_used,
    clippy::unwrap_in_result,
    reason = "test code: a relay that cannot be reached is the test's failure"
)]

use localixd_conformance::relay::page::{Page, Status, closed_with};
use localixd_conformance::relay::{Options, Relay};
use serde_json::{Value, json};
use std::net::TcpStream;
use std::thread;
use std::time::Duration;
use tungstenite::Message;
use tungstenite::protocol::WebSocket;

/// The origin the cases' relay serves pages of, and the account of their pages.
const ORIGIN: &str = "https://web.localix.test";
const ACCOUNT: &str = "acct-web";

/// The issuer the cases' tokens name: the relay takes the fake issuer's key, whatever its address.
const ISSUER: &str = "http://issuer.test";

fn relay() -> Relay {
    Relay::start(&Options::new(ISSUER).web(ORIGIN)).expect("a relay")
}

fn enroll() -> Value {
    json!({ "purpose": "enroll" })
}

/// A ticket for `purpose` asked from `origin`, or the status that refused it.
fn ticket(page: &Page<'_>, purpose: &Value, origin: &str) -> Result<(String, u64), Status> {
    page.ticket(purpose, origin).expect("the relay answers")
}

/// `path?ticket=` opened from `origin`, or the status that refused it.
fn open(
    page: &Page<'_>,
    path: &str,
    ticket: &str,
    origin: &str,
) -> Result<WebSocket<TcpStream>, Status> {
    page.open(path, ticket, origin).expect("the relay answers")
}

/// An enrolment socket of `page`, admitted.
fn enrolling(page: &Page<'_>) -> WebSocket<TcpStream> {
    let (ticket, _) = ticket(page, &enroll(), ORIGIN).expect("a ticket");
    let mut ws = open(page, "/v1/enroll", &ticket, ORIGIN).expect("upgraded");
    page.prove(&mut ws).expect("proved");
    ws
}

fn status(page: &Page<'_>, method: &str, path: &str, origin: &str) -> (u16, String) {
    page.http(method, path, Some(origin), "")
        .expect("the relay answers")
}

#[test]
fn a_page_is_never_a_machine_and_never_writes_the_log() {
    let relay = relay();
    let page = Page::new(&relay, ACCOUNT, 300, 1);
    let (ticket, _) = ticket(&page, &enroll(), ORIGIN).expect("a ticket");
    assert_eq!(open(&page, "/v1/link", &ticket, ORIGIN).err(), Some(401));
    assert_eq!(
        open(&page, "/v1/stream/spare", "x", ORIGIN).err(),
        Some(401)
    );
    let posted = page
        .http("POST", "/v1/log", Some(ORIGIN), "{}")
        .expect("the relay answers");
    assert_eq!(posted.0, 403);
    let (code, said) = status(&page, "GET", "/v1/log", ORIGIN);
    assert_eq!(code, 200);
    assert!(said.contains(&format!("access-control-allow-origin: {ORIGIN}\r\n")));
}

#[test]
fn only_the_origins_the_relay_serves_are_answered() {
    let relay = relay();
    let page = Page::new(&relay, ACCOUNT, 300, 2);
    let (code, said) = status(&page, "OPTIONS", "/v1/ticket", ORIGIN);
    assert_eq!(code, 204);
    assert!(said.contains("access-control-allow-headers: authorization, content-type\r\n"));
    assert!(!said.contains("access-control-allow-origin: *"));
    assert_eq!(
        status(&page, "GET", "/v1/machines", "https://evil.test").0,
        403
    );
    assert_eq!(
        ticket(&page, &enroll(), "https://evil.test").err(),
        Some(403)
    );
}

#[test]
fn a_ticket_opens_one_socket_once() {
    let relay = relay();
    let page = Page::new(&relay, ACCOUNT, 300, 3);
    let (ticket, lives) = ticket(&page, &enroll(), ORIGIN).expect("a ticket");
    assert_eq!(lives, 30);
    let mut ws = open(&page, "/v1/enroll", &ticket, ORIGIN).expect("upgraded");
    page.prove(&mut ws).expect("proved");
    assert_eq!(open(&page, "/v1/enroll", &ticket, ORIGIN).err(), Some(401));
    assert_eq!(
        open(&page, "/v1/enroll", "not-a-ticket", ORIGIN).err(),
        Some(401)
    );
}

#[test]
fn a_ticket_is_for_its_purpose_and_origin_and_spent_by_a_wrong_use() {
    let relay = relay();
    let page = Page::new(&relay, ACCOUNT, 300, 4);
    let machine = "00112233445566778899aabbccddeeff";
    let (first, _) = ticket(&page, &enroll(), ORIGIN).expect("a ticket");
    let elsewhere = format!("/v1/connect/{machine}");
    assert_eq!(open(&page, &elsewhere, &first, ORIGIN).err(), Some(403));
    assert_eq!(open(&page, "/v1/enroll", &first, ORIGIN).err(), Some(401));
    let (second, _) = ticket(&page, &enroll(), ORIGIN).expect("a ticket");
    assert_eq!(
        open(&page, "/v1/enroll", &second, "https://evil.test").err(),
        Some(403)
    );
    let reach = json!({ "purpose": "connect", "device": machine });
    assert_eq!(
        ticket(&page, &reach, ORIGIN).err(),
        Some(403),
        "a machine outside the log"
    );
}

#[test]
#[expect(
    clippy::disallowed_methods,
    reason = "a ticket's end is a moment of the wall clock the relay reads; nothing to wait on"
)]
fn a_ticket_ends_with_its_token() {
    let relay = relay();
    let page = Page::new(&relay, ACCOUNT, 2, 5);
    let (ticket, lives) = ticket(&page, &enroll(), ORIGIN).expect("a ticket");
    assert!(lives <= 2);
    thread::sleep(Duration::from_millis(lives * 1000 + 300));
    assert_eq!(open(&page, "/v1/enroll", &ticket, ORIGIN).err(), Some(401));
}

#[test]
fn one_ticket_used_at_once_from_many_sockets_opens_exactly_one() {
    let relay = relay();
    let (once, _) =
        ticket(&Page::new(&relay, ACCOUNT, 300, 6), &enroll(), ORIGIN).expect("a ticket");
    let opened = thread::scope(|scope| {
        let tries: Vec<_> = (0..16)
            .map(|_| {
                let (relay, once) = (&relay, &once);
                scope.spawn(move || {
                    open(
                        &Page::new(relay, ACCOUNT, 300, 6),
                        "/v1/enroll",
                        once,
                        ORIGIN,
                    )
                    .is_ok()
                })
            })
            .collect();
        tries
            .into_iter()
            .filter_map(|one| one.join().ok())
            .filter(|opened| *opened)
            .count()
    });
    assert_eq!(opened, 1);
}

#[test]
fn an_enrolment_socket_takes_only_its_own_steps_in_turn() {
    let relay = relay();
    let page = Page::new(&relay, ACCOUNT, 300, 7);
    let refused = |frame: &str| {
        let mut ws = enrolling(&page);
        ws.send(Message::Text(frame.to_owned().into()))
            .expect("sent");
        closed_with(&mut ws)
    };
    assert_eq!(
        refused(r#"{"enroll":{"rev":{"rid":"r1"}}}"#),
        4400,
        "a reveal before a request"
    );
    assert_eq!(
        refused(r#"{"enroll":{"acc":{"rid":"r1"}}}"#),
        4400,
        "an approver's step"
    );
    assert_eq!(
        refused(r#"{"enroll":{"done":{"rid":"r1"}}}"#),
        4400,
        "an approver's step"
    );
    assert_eq!(refused(r#"{"auth":"t"}"#), 4400, "a link's frame");
    assert_eq!(
        refused(r#"{"enroll":{"cancel":{"rid":"r1"}}}"#),
        4400,
        "a request it never made"
    );
    let mut ws = enrolling(&page);
    for rid in ["r2", "r3"] {
        let req = json!({ "enroll": { "req": { "rid": rid, "signPub": page.sign_pub() } } });
        ws.send(Message::Text(req.to_string().into()))
            .expect("sent");
    }
    assert_eq!(closed_with(&mut ws), 4400, "a second request");
}
