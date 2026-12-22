//! A plain request through the front (`GET /v1/machines`, `GET`/`POST /v1/log`, a page's ticket
//! and preflight, `GET /v1/ready`): passed to the relay as it came, one request a connection, and
//! its answer passed back. While a lie is told, the log's requests are answered from the lie
//! instead ([`super::lies`]): the page a device is shown, and a forked log's answer to its entry.

use super::super::Lie;
use super::lies::{forked, page, post_fork, shown, tip_frame};
use super::{Cmd, Front, Head, Kind, account_of};
use std::fmt::Write as _;
use std::time::Duration;
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _, copy_bidirectional};
use tokio::net::TcpStream;
use tokio::time::timeout;

/// How long a request and its answer may take through the front.
const WITHIN: Duration = Duration::from_secs(30);

/// Answers `head` from `down`.
pub(crate) async fn answer(front: &Front, mut down: TcpStream, head: Head) {
    if head.under() == "/v1/log"
        && let Some((status, body)) = lied(front, &mut down, &head).await
    {
        let origin = head.header("origin").map(str::to_owned);
        return reply(&mut down, status, &body, origin.as_deref()).await;
    }
    let Ok(mut up) = TcpStream::connect(("127.0.0.1", front.upstream)).await else {
        return reply(&mut down, 502, "", None).await;
    };
    let mut sent = closing(&head);
    sent.extend_from_slice(&head.rest);
    if up.write_all(&sent).await.is_err() {
        return;
    }
    // The relay answers and closes (`connection: close`); the client's end follows.
    let _carried = timeout(WITHIN, copy_bidirectional(&mut down, &mut up)).await;
}

/// The request's head again, asking the relay to close once it answered.
fn closing(head: &Head) -> Vec<u8> {
    let mut text = format!("{} {} HTTP/1.1\r\n", head.first, head.second);
    for (name, value) in &head.headers {
        if name != "connection" && name != "keep-alive" {
            let _written = write!(text, "{name}: {value}\r\n");
        }
    }
    text.push_str("connection: close\r\n\r\n");
    text.into_bytes()
}

/// The lie's answer to a log request, when one is told to its device.
async fn lied(front: &Front, down: &mut TcpStream, head: &Head) -> Option<(u16, String)> {
    if front.state().await.lie == Some(Lie::Refused) {
        return Some((503, "{}".to_owned()));
    }
    let token = head.bearer()?;
    let account = account_of(token)?;
    let device = front
        .state()
        .await
        .tokens
        .get(token)
        .map(|(_, device)| device.clone());
    if head.first == "POST" {
        let device = device.as_deref();
        forked(front, device).await?;
        let body = body(down, head).await?;
        let (status, answer) = post_fork(front, &account, device, &body).await;
        if let (201, Some(device)) = (status, device)
            && let Some(entries) = shown(front, &account, Some(device)).await
        {
            tell_links(front, device, &tip_frame(&entries)).await;
        }
        return Some((status, answer));
    }
    let entries = shown(front, &account, device.as_deref()).await?;
    let after = head
        .second
        .split_once("after=")
        .and_then(|(_, after)| after.split('&').next()?.parse().ok())
        .unwrap_or(0);
    Some((200, page(&entries, after)))
}

/// Tells every open link of `device` the text `frame`.
pub(crate) async fn tell_links(front: &Front, device: &str, frame: &str) {
    let state = front.state().await;
    for (id, open) in &state.open {
        let theirs = state.who(*id).is_some_and(|(_, of)| of == device);
        if open.kind == Kind::Link && theirs {
            let _told = open.tx.try_send(Cmd::Text(frame.to_owned()));
        }
    }
}

/// The request's body: what came with its head, then the rest of its `content-length`.
async fn body(down: &mut TcpStream, head: &Head) -> Option<Vec<u8>> {
    let length: usize = head.header("content-length")?.parse().ok()?;
    let mut body = head.rest.clone();
    while body.len() < length {
        let mut chunk = vec![0_u8; length - body.len()];
        let read = timeout(WITHIN, down.read(&mut chunk)).await.ok()?.ok()?;
        if read == 0 {
            return None;
        }
        body.extend_from_slice(&chunk[..read]);
    }
    Some(body)
}

/// Writes an answer of `status` with the JSON `body`, served to `origin` when a page asked.
async fn reply(down: &mut TcpStream, status: u16, body: &str, origin: Option<&str>) {
    let reason = match status {
        200 => "OK",
        201 => "Created",
        400 => "Bad Request",
        409 => "Conflict",
        503 => "Service Unavailable",
        _ => "Bad Gateway",
    };
    let cors = origin.map_or_else(String::new, |origin| {
        format!("access-control-allow-origin: {origin}\r\nvary: origin\r\n")
    });
    let text = format!(
        "HTTP/1.1 {status} {reason}\r\ncontent-type: application/json\r\ncache-control: no-store\r\n{cors}content-length: {}\r\nconnection: close\r\n\r\n{body}",
        body.len()
    );
    let _written = down.write_all(text.as_bytes()).await;
    let _shut = down.shutdown().await;
}
