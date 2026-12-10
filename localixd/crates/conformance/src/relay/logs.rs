//! `GET /v1/log?after=<seq>` and `POST /v1/log` of the fake relay (`docs/trust.md`, "The
//! relay"): bearer only, as `/v1/machines`; the page and the post's answer are the hub's, which
//! keeps the logs ([`super::hub`]).

use super::http::{Head, answer};
use super::hub::{ToHub, TrustCall};
use localixd_contracts::wire::base64::decode_url;
use serde_json::Value;
use std::net::TcpStream;
use std::sync::mpsc::{SyncSender, sync_channel};
use std::time::Duration;

/// How long the hub may take to answer.
const WITHIN: Duration = Duration::from_secs(10);
/// The most a post's body may be.
const BODY_MOST: usize = 4096;

/// Answers one request of `/v1/log` from the bearer `who` (token and account).
pub(super) fn serve(
    socket: &mut TcpStream,
    head: &Head,
    who: Option<(String, String)>,
    hub: &SyncSender<ToHub>,
) {
    let Some((token, account)) = who else {
        return answer(socket, 401, "");
    };
    let (status, body) = match head.method.as_str() {
        "GET" => get(&head.path, token, account, hub),
        "POST" => post(socket, head, token, account, hub),
        _ => (404, String::new()),
    };
    answer(socket, status, &body);
}

fn get(path: &str, token: String, account: String, hub: &SyncSender<ToHub>) -> (u16, String) {
    let after = match path.split_once("?after=") {
        None if path == "/v1/log" => Some(0),
        None => None,
        Some((_, after)) => after.parse().ok(),
    };
    let Some(after) = after else {
        return malformed();
    };
    let (reply, answered) = sync_channel(1);
    let call = TrustCall::Get {
        account,
        token,
        after,
        reply,
    };
    let page =
        (hub.send(ToHub::Trust(call)).ok()).and_then(|()| answered.recv_timeout(WITHIN).ok());
    page.map_or((503, String::new()), |page| (200, page))
}

fn post(
    socket: &mut TcpStream,
    head: &Head,
    token: String,
    account: String,
    hub: &SyncSender<ToHub>,
) -> (u16, String) {
    let body = head.body(socket).filter(|body| body.len() <= BODY_MOST);
    let value: Option<Value> = body.and_then(|body| serde_json::from_slice(&body).ok());
    let entry = value.as_ref().and_then(|value| {
        let object = value.as_object().filter(|object| object.len() == 1)?;
        decode_url(object.get("entry")?.as_str()?).ok()
    });
    let Some(entry) = entry else {
        return malformed();
    };
    let (reply, answered) = sync_channel(1);
    let call = TrustCall::Post {
        account,
        token,
        entry,
        reply,
    };
    let posted =
        (hub.send(ToHub::Trust(call)).ok()).and_then(|()| answered.recv_timeout(WITHIN).ok());
    posted.unwrap_or((503, String::new()))
}

fn malformed() -> (u16, String) {
    (400, r#"{"error":"malformed"}"#.to_owned())
}
