//! Concurrent MCP stdio message loop over `localixd_transport::Lines`: bounded queues (S6),
//! `notifications/cancelled` aborts the named in-flight request, and EOF drains in-flight calls.

use std::collections::BTreeMap;
use std::sync::Arc;

use futures::{SinkExt as _, StreamExt as _};
use localixd_mcp::{Body, Incoming, Server, ServerInfo, Tools, read};
use localixd_transport::Lines;
use serde_json::Value;
use tokio::sync::mpsc;
use tokio::task::AbortHandle;

/// Maximum outgoing frames buffered before tool tasks backpressure (S6).
const OUT_QUEUE: usize = 256;
/// Maximum concurrent MCP requests served at once (S6).
const MAX_IN_FLIGHT: usize = 64;

enum Out {
    Line(Value),
    Done(String),
}

/// Runs the stdio JSON-RPC loop until stdin ends and every in-flight request finishes.
pub(crate) async fn run(
    info: ServerInfo,
    tools: Arc<dyn Tools>,
    (mut sink, mut stream): Lines,
) -> std::io::Result<()> {
    let info = Arc::new(info);
    let (out_tx, mut out_rx) = mpsc::channel::<Out>(OUT_QUEUE);
    let mut running: BTreeMap<String, AbortHandle> = BTreeMap::new();
    let mut open = true;
    while open || !running.is_empty() {
        tokio::select! {
            Some(next) = out_rx.recv() => match next {
                Out::Line(message) => {
                    sink.send(message.to_string()).await?;
                }
                Out::Done(id) => {
                    let _removed = running.remove(&id);
                }
            },
            incoming = stream.next(), if open => match incoming {
                None => open = false,
                Some(line) => {
                    let line = line?;
                    handle_line(&line, &info, &tools, &out_tx, &mut running).await;
                }
            },
        }
    }
    drop(sink.close().await);
    Ok(())
}

async fn handle_line(
    line: &str,
    info: &Arc<ServerInfo>,
    tools: &Arc<dyn Tools>,
    out_tx: &mpsc::Sender<Out>,
    running: &mut BTreeMap<String, AbortHandle>,
) {
    if line.trim().is_empty() {
        return;
    }
    let incoming = match read(line.as_bytes()) {
        Ok(incoming) => incoming,
        Err(unreadable) => {
            let _closed = out_tx.send(Out::Line(unreadable.reply())).await;
            return;
        }
    };
    if let Some(id) = cancelled_id(&incoming) {
        if let Some(task) = running.remove(&id) {
            task.abort();
        }
        return;
    }
    let Incoming::Request(request) = &incoming else {
        return;
    };
    if running.len() >= MAX_IN_FLIGHT {
        let busy = localixd_mcp::RpcError::new(
            localixd_mcp::error::INTERNAL_ERROR,
            "too many concurrent requests",
        )
        .reply(Some(&request.id));
        let _closed = out_tx.send(Out::Line(busy)).await;
        return;
    }
    let id = request.id.to_string();
    let handle = tokio::spawn(answer_request(
        Arc::clone(info),
        Arc::clone(tools),
        incoming,
        id.clone(),
        out_tx.clone(),
    ));
    running.insert(id, handle.abort_handle());
}

fn cancelled_id(incoming: &Incoming) -> Option<String> {
    match incoming {
        Incoming::Notification { method, params } if method == "notifications/cancelled" => {
            params.get("requestId").map(Value::to_string)
        }
        Incoming::Notification { .. } | Incoming::Request(_) => None,
    }
}

async fn answer_request(
    info: Arc<ServerInfo>,
    tools: Arc<dyn Tools>,
    incoming: Incoming,
    id: String,
    out_tx: mpsc::Sender<Out>,
) {
    let lines = out_tx.clone();
    let notify = move |notification: Value| {
        let _full = lines.try_send(Out::Line(notification));
    };
    let server = Server {
        info: &info,
        tools: tools.as_ref(),
    };
    let answer = server.answer(incoming, None, &notify).await;
    match answer.body {
        Body::Reply(reply) | Body::Listen(reply) => {
            let _closed = out_tx.send(Out::Line(reply)).await;
        }
        Body::Accepted => {}
    }
    let _closed = out_tx.send(Out::Done(id)).await;
}
