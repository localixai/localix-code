//! Asks an older `serve` whether ending it would end anything (`idle`): on a connection of its
//! own, apart from the client's, the bridge says `initialize`, then reads
//! `_ai.localix/terminals/list` and every page of `session/list`. The whole asking has one
//! deadline ([`ASK_WITHIN`], E5), and the pages a bound ([`MOST_PAGES`], S6); a `serve` that does
//! not answer in time, or has more pages, cannot say.

use std::path::Path;
use std::time::Duration;

use futures::{SinkExt as _, StreamExt as _};
use localixd_contracts::meta::{self, OutdatedIdle};
use localixd_transport::{CLIENT_MESSAGE_BYTES, LineSink, LineStream, Socket};
use serde_json::{Value, json};

use super::idle::{self, Said};

/// How long the asking may take: three short reads of a daemon's own state.
const ASK_WITHIN: Duration = Duration::from_secs(5);

/// The most `session/list` pages read.
const MOST_PAGES: usize = 64;

/// Whether the `serve` on `socket` holds no turn and no running terminal, as it says at `url`.
pub async fn idle(socket: &Path, url: &str) -> OutdatedIdle {
    let asked = tokio::time::timeout(ASK_WITHIN, ask(socket, url)).await;
    asked
        .map_or(Said::Unsaid, |said| said.unwrap_or(Said::Unsaid))
        .idle()
}

/// The asking itself; none when the connection fails.
async fn ask(socket: &Path, url: &str) -> Option<Said> {
    let (mut to, mut from) = Socket::connect_to(socket, url, CLIENT_MESSAGE_BYTES)
        .await
        .ok()?;
    let mut ids = 0_u64;
    let hello = json!({
        "protocolVersion": 2,
        "capabilities": { "_meta": meta::advertisement() },
        "info": { "name": "localixd acp", "version": env!("CARGO_PKG_VERSION") },
    });
    call((&mut to, &mut from), &mut ids, "initialize", hello).await?;
    let terminals = "_ai.localix/terminals/list";
    let listed = call((&mut to, &mut from), &mut ids, terminals, json!({})).await?;
    let mut said = idle::terminals(&listed);
    let mut cursor: Option<String> = None;
    for _page in 0..MOST_PAGES {
        let params = cursor
            .take()
            .map_or_else(|| json!({}), |at| json!({ "cursor": at }));
        let page = call((&mut to, &mut from), &mut ids, "session/list", params).await?;
        let (on_page, next) = idle::sessions(&page);
        said = said.and(on_page);
        if next.is_none() {
            drop(to.close().await);
            return Some(said);
        }
        cursor = next;
    }
    drop(to.close().await);
    Some(said.and(Said::Unsaid))
}

/// Sends a request and reads until its answer; none when the connection ends first.
async fn call(
    (to, from): (&mut LineSink, &mut LineStream),
    ids: &mut u64,
    method: &str,
    params: Value,
) -> Option<Value> {
    *ids = ids.saturating_add(1);
    let id = *ids;
    let request = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
    to.send(request.to_string()).await.ok()?;
    while let Some(Ok(line)) = from.next().await {
        let Ok(message) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if message.get("method").is_none() && message.get("id") == Some(&Value::from(id)) {
            return Some(message);
        }
    }
    None
}
