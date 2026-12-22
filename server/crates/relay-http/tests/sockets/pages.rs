//! A page over real sockets (docs/RELAY.md, "Pages"): its token taken for `GET /v1/machines`,
//! `GET /v1/log` and `POST /v1/ticket` alone; an origin the relay does not serve refused `403`
//! (a plain request, a preflight, an upgrade) and a served one named in the answer; a ticket that
//! opens one socket, `401` when unknown or used, `403` for another purpose or origin; and a page
//! of the log reaching a machine through it. A sign-in that ended opens no socket after it.

use super::frames::closed;
use super::harness::{Device, Lab, OTHER_PAGE, PAGE, next_binary, next_text};
use super::page::{ENROLL, connect_to};
use super::trust::idle;
use futures_util::SinkExt as _;
use relay_domain::{ClientId, Crypto as _, Timestamp};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::http::StatusCode;

#[tokio::test]
async fn a_pages_token_is_taken_for_its_three_requests_and_nothing_else() {
    let lab = Lab::start().await;
    let page = lab.page_token("a");
    let machines = lab
        .page_call(("GET", "/v1/machines"), Some(&page), Some(PAGE), "")
        .await;
    assert_eq!(
        (machines.status, machines.body.clone()),
        (200, serde_json::json!([]))
    );
    assert_eq!(machines.header("access-control-allow-origin"), Some(PAGE));
    let log = lab
        .page_call(("GET", "/v1/log"), Some(&page), Some(PAGE), "")
        .await;
    assert_eq!(log.status, 200);
    let write = lab
        .page_call(("POST", "/v1/log"), Some(&page), Some(PAGE), "{}")
        .await;
    assert_eq!(write.status, 403);
    for path in ["/v1/link", "/v1/stream/spare"] {
        let dialled = lab.dial(path, Some(&page), Some("localix-relay.v2")).await;
        assert_eq!(dialled.err(), Some(StatusCode::UNAUTHORIZED), "{path}");
    }
    let device = lab.token("a");
    let asked = lab
        .page_call(("POST", "/v1/ticket"), Some(&device), Some(PAGE), ENROLL)
        .await;
    assert_eq!(asked.status, 401);
}

#[tokio::test]
async fn an_origin_not_served_is_403_and_a_served_one_is_named_never_star() {
    let lab = Lab::start().await;
    let page = lab.page_token("a");
    let elsewhere = "https://evil.example";
    let plain = lab
        .page_call(("GET", "/v1/machines"), Some(&page), Some(elsewhere), "")
        .await;
    assert_eq!(plain.status, 403);
    assert_eq!(plain.header("access-control-allow-origin"), None);
    let preflight = lab
        .page_call(("OPTIONS", "/v1/ticket"), None, Some(elsewhere), "")
        .await;
    assert_eq!(preflight.status, 403);
    let upgrade = lab.dial_page("/v1/enroll?ticket=AA", elsewhere).await;
    assert_eq!(upgrade.err(), Some(StatusCode::FORBIDDEN));
    let served = lab
        .page_call(("OPTIONS", "/v1/ticket"), None, Some(PAGE), "")
        .await;
    assert_eq!(served.status, 204);
    assert_eq!(served.header("access-control-allow-origin"), Some(PAGE));
    let methods = served.header("access-control-allow-methods").unwrap();
    assert!(methods.contains("post") && methods.contains("get"));
    let headers = served.header("access-control-allow-headers").unwrap();
    assert!(headers.contains("authorization"));
    let daemon = lab.call("GET", "/v1/machines", &lab.token("a"), "").await;
    assert_eq!(daemon.0, 200);
}

#[tokio::test]
async fn a_ticket_is_asked_from_a_served_origin_for_a_machine_of_the_log() {
    let lab = Lab::start().await;
    let page = lab.page_token("a");
    let stranger = Device::new(9);
    let refused = lab
        .page_call(
            ("POST", "/v1/ticket"),
            Some(&page),
            Some(PAGE),
            &connect_to(&stranger),
        )
        .await;
    assert_eq!(refused.status, 403);
    let no_origin = lab
        .page_call(("POST", "/v1/ticket"), Some(&page), None, ENROLL)
        .await;
    assert_eq!(no_origin.status, 403);
    let malformed = r#"{"purpose":"link"}"#;
    let bad = lab
        .page_call(("POST", "/v1/ticket"), Some(&page), Some(PAGE), malformed)
        .await;
    assert_eq!(bad.status, 400);
    lab.trust("a", &Device::new(1)).await;
    let ticket = lab.ticket(&page, PAGE, &connect_to(&Device::new(1))).await;
    assert_eq!(ticket.len(), 43);
}

#[tokio::test]
async fn a_ticket_opens_one_socket_for_its_purpose_and_origin() {
    let lab = Lab::start().await;
    let page = lab.page_token("a");
    let unknown = lab
        .dial_page(&format!("/v1/enroll?ticket={}", "A".repeat(43)), PAGE)
        .await;
    assert_eq!(unknown.err(), Some(StatusCode::UNAUTHORIZED));
    let none = lab.dial_page("/v1/enroll", PAGE).await;
    assert_eq!(none.err(), Some(StatusCode::UNAUTHORIZED));
    let ticket = lab.ticket(&page, PAGE, ENROLL).await;
    let enroll = format!("/v1/enroll?ticket={ticket}");
    assert!(lab.dial_page(&enroll, PAGE).await.is_ok());
    let used = lab.dial_page(&enroll, PAGE).await;
    assert_eq!(used.err(), Some(StatusCode::UNAUTHORIZED));
    lab.trust("a", &Device::new(1)).await;
    let ticket = lab.ticket(&page, PAGE, ENROLL).await;
    let other_purpose = format!("/v1/connect/{}?ticket={ticket}", Device::new(1).id());
    assert_eq!(
        lab.dial_page(&other_purpose, PAGE).await.err(),
        Some(StatusCode::FORBIDDEN)
    );
    let ticket = lab.ticket(&page, PAGE, ENROLL).await;
    let other_origin = format!("/v1/enroll?ticket={ticket}");
    assert_eq!(
        lab.dial_page(&other_origin, OTHER_PAGE).await.err(),
        Some(StatusCode::FORBIDDEN)
    );
}

#[tokio::test]
async fn a_page_of_the_log_reaches_a_machine_through_a_ticket() {
    let lab = Lab::start().await;
    let (machine, browser) = (Device::new(1), Device::new(2));
    let mut link = lab.link("a", &machine, "desk").await;
    lab.trust("a", &browser).await;
    let page = lab.page_token("a");
    let path = format!("/v1/connect/{}", machine.id());
    let mut client = lab
        .page_socket((&path, &connect_to(&machine)), &page, &browser, PAGE)
        .await;
    let open: serde_json::Value = serde_json::from_str(&next_text(&mut link).await).unwrap();
    let id = open["open"].as_str().unwrap();
    let mut stream = lab.proven(&format!("/v1/stream/{id}"), "a", &machine).await;
    client.send(Message::binary(vec![1, 2, 3])).await.unwrap();
    assert_eq!(next_binary(&mut stream).await, vec![1, 2, 3]);
    stream.send(Message::binary(vec![4])).await.unwrap();
    assert_eq!(next_binary(&mut client).await, vec![4]);
}

/// The machine's end of the stream its link was just asked to open.
async fn dialled(
    lab: &Lab,
    link: &mut super::harness::Client,
    machine: &Device,
) -> super::harness::Client {
    let open: serde_json::Value = serde_json::from_str(&next_text(link).await).unwrap();
    let id = open["open"].as_str().unwrap();
    lab.proven(&format!("/v1/stream/{id}"), "a", machine).await
}

#[tokio::test]
async fn a_renewal_moves_a_page_s_deadline_and_none_lets_it_end_at_its_token_s_exp() {
    let lab = Lab::start().await;
    let (machine, browser) = (Device::new(1), Device::new(2));
    let mut link = lab.link("a", &machine, "desk").await;
    lab.trust("a", &browser).await;
    // A token about to end: long enough for the setup below on a busy runner.
    let short = lab.token_with("a", |c| {
        c.client_id = ClientId::new("code-web");
        c.exp = Timestamp::from_secs(c.iat.secs() + 5);
    });
    let path = format!("/v1/connect/{}", machine.id());
    let mut kept = lab
        .page_socket((&path, &connect_to(&machine)), &short, &browser, PAGE)
        .await;
    let mut stream = dialled(&lab, &mut link, &machine).await;
    // The pages' bearer renews for the page's device: its socket ends with the new token.
    let renewed = lab
        .page_call(
            ("POST", "/v1/renew"),
            Some(&lab.page_token("a")),
            None,
            &format!(r#"{{"device":"{}"}}"#, browser.id()),
        )
        .await;
    assert_eq!(renewed.status, 200, "{}", renewed.head);
    assert!(renewed.body["exp"].as_u64().unwrap() > 0);
    idle(&mut kept, 6500).await;
    kept.send(Message::binary(vec![7])).await.unwrap();
    assert_eq!(next_binary(&mut stream).await, vec![7]);
    // A device's own token renews nothing, and a body that names no device is refused.
    let device = lab
        .page_call(
            ("POST", "/v1/renew"),
            Some(&lab.token("a")),
            None,
            &format!(r#"{{"device":"{}"}}"#, browser.id()),
        )
        .await;
    assert_eq!(device.status, 401);
    let malformed = lab
        .page_call(
            ("POST", "/v1/renew"),
            Some(&lab.page_token("a")),
            None,
            "{}",
        )
        .await;
    assert_eq!(malformed.status, 400);
}

#[tokio::test]
async fn a_page_s_socket_never_renewed_ends_4401_expired() {
    let lab = Lab::start().await;
    let (machine, browser) = (Device::new(1), Device::new(2));
    let mut link = lab.link("a", &machine, "desk").await;
    lab.trust("a", &browser).await;
    let short = lab.token_with("a", |c| {
        c.client_id = ClientId::new("code-web");
        c.exp = Timestamp::from_secs(c.iat.secs() + 5);
    });
    let path = format!("/v1/connect/{}", machine.id());
    let mut left = lab
        .page_socket((&path, &connect_to(&machine)), &short, &browser, PAGE)
        .await;
    let _stream = dialled(&lab, &mut link, &machine).await;
    assert_eq!(closed(&mut left).await, (4401, "expired".into()));
}

#[tokio::test]
async fn a_spare_paired_page_stream_keeps_its_grant_enforcement() {
    let lab = Lab::start().await;
    let (machine, browser) = (Device::new(1), Device::new(2));
    let _link = lab.link("a", &machine, "desk").await;
    lab.trust("a", &browser).await;
    let mut spare = lab.proven("/v1/stream/spare", "a", &machine).await;
    let token_g1 = lab.page_token_grant("a", "grant-1");
    let token_g2 = lab.page_token_grant("a", "grant-2");
    let path = format!("/v1/connect/{}", machine.id());
    let mut page_ws = lab
        .page_socket((&path, &connect_to(&machine)), &token_g1, &browser, PAGE)
        .await;
    // Confirm the spare-paired stream is live and flowing.
    page_ws.send(Message::binary(vec![42])).await.unwrap();
    assert_eq!(next_binary(&mut spare).await, vec![42]);
    // Renewal with a different grant MUST be rejected 403 even though the stream paired via spare.
    let body = format!(r#"{{"device":"{}"}}"#, browser.id());
    let wrong = lab
        .page_call(("POST", "/v1/renew"), Some(&token_g2), None, &body)
        .await;
    assert_eq!(wrong.status, 403, "{}", wrong.head);
    // Renewal with the matching grant succeeds.
    let ok = lab
        .page_call(("POST", "/v1/renew"), Some(&token_g1), None, &body)
        .await;
    assert_eq!(ok.status, 200, "{}", ok.head);
}

#[tokio::test]
async fn a_socket_whose_grant_ended_before_its_proof_closes_4401_and_asks_the_machine_nothing() {
    let lab = Lab::start().await;
    let (machine, browser) = (Device::new(1), Device::new(2));
    let _link = lab.link("a", &machine, "desk").await;
    lab.trust("a", &browser).await;
    let mut spare = lab.spare("a", &machine).await;
    let ended = lab.page_token_grant("a", "grant-1");
    let to = connect_to(&machine);
    let path = format!("/v1/connect/{}", machine.id());
    // One socket waits for its proof, two tickets are not used yet, when the sign-in ends.
    let ticket = lab.ticket(&ended, PAGE, &to).await;
    let enrol = lab.ticket(&ended, PAGE, ENROLL).await;
    let first = format!("{path}?ticket={}", lab.ticket(&ended, PAGE, &to).await);
    let mut proving = lab.dial_page(&first, PAGE).await.unwrap();
    let challenge = next_text(&mut proving).await;
    let grant = relay_crypto::Ed25519Sha256.sha256(b"grant-1");
    let _open = lab.relay.revoke_session("a", Some(&grant));
    let proof = browser.prove(&lab.origin, &challenge, &ended);
    proving.send(Message::text(proof)).await.unwrap();
    assert_eq!(closed(&mut proving).await, (4401, "token".into()));
    for late in [
        format!("{path}?ticket={ticket}"),
        format!("/v1/enroll?ticket={enrol}"),
    ] {
        let mut ws = lab.dial_page(&late, PAGE).await.unwrap();
        let proof = browser.prove(&lab.origin, &next_text(&mut ws).await, &ended);
        ws.send(Message::text(proof)).await.unwrap();
        assert_eq!(closed(&mut ws).await, (4401, "token".into()), "{late}");
    }
    // The spare, which a stream takes before any `open`, still waits, and the same person's next sign-in takes it.
    let next = lab.page_token_grant("a", "grant-2");
    let mut page = lab.page_socket((&path, &to), &next, &browser, PAGE).await;
    page.send(Message::binary(vec![5])).await.unwrap();
    assert_eq!(next_binary(&mut spare).await, vec![5]);
}
