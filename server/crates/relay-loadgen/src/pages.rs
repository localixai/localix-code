//! `pages`: pages opening sockets to machines as the Web's page does (docs/RELAY.md, "Pages"), as
//! fast as `concurrency` workers can for `secs` seconds: a ticket asked with the pages' bearer
//! (`POST /v1/ticket`), the socket dialled with it from the page's origin and proven over the
//! bearer's digest, one frame echoed through the machine, the socket closed. Opens per second and
//! the time each took.

use crate::clock::{mark, percentile, ratio};
use crate::device::{Device, token_digest};
use crate::fleet;
use crate::issuer::{Issuer, PAGES};
use crate::machine::{Machine, Rig};
use crate::socket::{Dial, Failed, open, prove};
use futures_util::{SinkExt as _, StreamExt as _};
use serde_json::{Value, json};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::{Bytes, Message};

/// The report's lines.
pub(crate) async fn run(
    rig: &Arc<Rig>,
    issuer: &Issuer,
    machines: &[Arc<Machine>],
    (concurrency, secs, now): (usize, u64, u64),
) -> Result<Vec<String>, Failed> {
    let mut fleet = fleet::start(rig, machines, 256);
    fleet.placed(machines.len()).await;
    let base = mark();
    let deadline = Duration::from_secs(secs);
    let tasks: Vec<_> = (0..concurrency)
        .filter_map(|w| {
            machines
                .get(w % machines.len().max(1))
                .map(|m| (w, Arc::clone(m)))
        })
        .map(|(w, machine)| {
            let token = issuer.token((&rig.relay, PAGES), &machine.account.sub, now);
            let rig = Arc::clone(rig);
            tokio::spawn(async move { worker(&rig, &machine, (&token, w), (base, deadline)).await })
        })
        .collect();
    let (mut took, mut failed, mut first) = (Vec::new(), 0usize, None);
    for task in tasks {
        let (t, f, why) = task.await?;
        took.extend(t);
        failed += f;
        first = first.or(why);
    }
    let per_sec = ratio(u64::try_from(took.len()).unwrap_or(u64::MAX), secs);
    Ok(vec![
        format!(
            "pages: {} sockets opened in {secs} s by {concurrency} pages, {per_sec:.0}/s, {failed} failed",
            took.len()
        ),
        format!(
            "open: p50 {:?} p99 {:?}",
            percentile(&mut took, 500),
            percentile(&mut took, 990)
        ),
        format!(
            "first failure: {}",
            first.unwrap_or_else(|| "none".to_owned())
        ),
    ])
}

async fn worker(
    rig: &Rig,
    machine: &Machine,
    (token, w): (&str, usize),
    (base, deadline): (Instant, Duration),
) -> (Vec<Duration>, usize, Option<String>) {
    let page = Device::of(&format!("page-{w}"));
    let digest = token_digest(token);
    let (mut took, mut failed, mut first) = (Vec::new(), 0, None);
    while base.elapsed() < deadline {
        let started = mark();
        match once(rig, machine, (&page, token, &digest)).await {
            Ok(()) => took.push(started.elapsed()),
            Err(why) => {
                failed += 1;
                first = first.or_else(|| Some(why.to_string()));
            }
        }
    }
    (took, failed, first)
}

/// One page's socket: ticket, dial, proof, one echo.
async fn once(
    rig: &Rig,
    machine: &Machine,
    (page, token, digest): (&Device, &str, &[u8; 32]),
) -> Result<(), Failed> {
    let ticket = ticket(rig, token, &machine.device.id).await?;
    let path = format!("/relay/v1/connect/{}?ticket={ticket}", machine.device.id);
    let dial = Dial {
        at: rig.at,
        path: &path,
        bearer: None,
        origin: Some(&rig.origin),
    };
    let mut ws = open(&dial).await?;
    prove(&mut ws, page, &rig.relay, digest).await?;
    ws.send(Message::Binary(Bytes::from_static(b"page")))
        .await?;
    while let Some(message) = ws.next().await {
        match message? {
            Message::Binary(_) => return Ok(ws.close(None).await?),
            Message::Close(frame) => {
                return Err(format!("closed before its echo: {frame:?}").into());
            }
            Message::Text(_) | Message::Ping(_) | Message::Pong(_) | Message::Frame(_) => {}
        }
    }
    Err("the stream ended before its echo".into())
}

/// `POST /relay/v1/ticket` for `machine`, as the session service asks it for a page.
async fn ticket(rig: &Rig, token: &str, machine: &str) -> Result<String, Failed> {
    let body = json!({"purpose": "connect", "device": machine}).to_string();
    let request = format!(
        "POST /relay/v1/ticket HTTP/1.1\r\nHost: {}\r\nAuthorization: Bearer {token}\r\nOrigin: {}\r\n\
         Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        rig.at,
        rig.origin,
        body.len()
    );
    let mut tcp = TcpStream::connect(rig.at).await?;
    tcp.write_all(request.as_bytes()).await?;
    let mut answer = Vec::new();
    tcp.read_to_end(&mut answer).await?;
    let text = String::from_utf8(answer)?;
    let (head, body) = text.split_once("\r\n\r\n").ok_or("no body")?;
    if !head.starts_with("HTTP/1.1 200") {
        return Err(head.lines().next().unwrap_or_default().to_owned().into());
    }
    let answer: Value = serde_json::from_str(body)?;
    Ok(answer
        .get("ticket")
        .and_then(Value::as_str)
        .ok_or("no ticket")?
        .to_owned())
}
