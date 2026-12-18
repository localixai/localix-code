//! Concurrent MCP stdio message loop over `localixd_transport::Lines`: bounded queues (S6),
//! `notifications/cancelled` aborts the named in-flight request, `JoinSet` reaps completions and
//! panics cleanly without hanging EOF, immediate errors bypass `out_tx` (no self-deadlock, P2),
//! and early I/O errors abort and briefly drain in-flight calls so `TerminalGuard::drop` runs (S3).

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use futures::{SinkExt as _, StreamExt as _};
use localixd_mcp::{Body, Incoming, Server, ServerInfo, Tools, read};
use localixd_transport::Lines;
use serde_json::Value;
use tokio::sync::mpsc;
use tokio::task::{AbortHandle, Id, JoinSet};

/// Maximum outgoing frames buffered before tool tasks backpressure (S6).
const OUT_QUEUE: usize = 256;
/// Maximum concurrent MCP requests served at once (S6).
const MAX_IN_FLIGHT: usize = 64;
/// Bound for draining aborted tool tasks on early stdio error so terminal guards clean up (S3).
const DRAIN_WITHIN: Duration = Duration::from_secs(2);

/// Tracks active tool tasks so cancels, panics, duplicate IDs, and error teardown stay consistent.
#[derive(Default)]
struct InFlight {
    tasks: JoinSet<()>,
    by_id: BTreeMap<String, (Id, AbortHandle)>,
    by_task: BTreeMap<Id, String>,
}

impl InFlight {
    fn len(&self) -> usize {
        self.by_id.len()
    }

    fn is_empty(&self) -> bool {
        self.tasks.is_empty()
    }

    fn contains(&self, id: &str) -> bool {
        self.by_id.contains_key(id)
    }

    fn spawn(&mut self, id: String, fut: impl Future<Output = ()> + Send + 'static) {
        let handle = self.tasks.spawn(fut);
        let task_id = handle.id();
        self.by_id.insert(id.clone(), (task_id, handle));
        self.by_task.insert(task_id, id);
    }

    fn cancel(&mut self, id: &str) {
        if let Some((task_id, handle)) = self.by_id.remove(id) {
            self.by_task.remove(&task_id);
            handle.abort();
        }
    }

    fn finished(&mut self, res: Result<(Id, ()), tokio::task::JoinError>) {
        let task_id = match res {
            Ok((task_id, ())) => task_id,
            Err(error) => error.id(),
        };
        if let Some(id) = self.by_task.remove(&task_id) {
            self.by_id.remove(&id);
        }
    }

    async fn abort_and_drain(&mut self) {
        self.by_id.clear();
        self.by_task.clear();
        self.tasks.abort_all();
        drop(
            tokio::time::timeout(DRAIN_WITHIN, async {
                while self.tasks.join_next().await.is_some() {}
            })
            .await,
        );
    }
}

/// Runs the stdio JSON-RPC loop until stdin ends and every in-flight request finishes.
pub(crate) async fn run(
    info: ServerInfo,
    tools: Arc<dyn Tools>,
    (mut sink, mut stream): Lines,
) -> std::io::Result<()> {
    let info = Arc::new(info);
    let (out_tx, mut out_rx) = mpsc::channel::<Value>(OUT_QUEUE);
    let mut running = InFlight::default();
    let outcome = run_loop(
        &info,
        &tools,
        &mut sink,
        &mut stream,
        &out_tx,
        &mut out_rx,
        &mut running,
    )
    .await;
    if outcome.is_err() {
        running.abort_and_drain().await;
        return outcome;
    }
    // Drain any final lines queued just before the last task exited.
    drop(out_tx);
    while let Some(message) = out_rx.recv().await {
        sink.send(message.to_string()).await?;
    }
    drop(sink.close().await);
    Ok(())
}

async fn run_loop(
    info: &Arc<ServerInfo>,
    tools: &Arc<dyn Tools>,
    sink: &mut localixd_transport::LineSink,
    stream: &mut localixd_transport::LineStream,
    out_tx: &mpsc::Sender<Value>,
    out_rx: &mut mpsc::Receiver<Value>,
    running: &mut InFlight,
) -> std::io::Result<()> {
    let mut open = true;
    while open || !running.is_empty() {
        tokio::select! {
            Some(message) = out_rx.recv() => {
                sink.send(message.to_string()).await?;
            }
            Some(done) = running.tasks.join_next_with_id(), if !running.is_empty() => {
                running.finished(done);
            }
            incoming = stream.next(), if open => match incoming {
                None => open = false,
                Some(line) => {
                    let line = line?;
                    if let Some(reply) = handle_line(&line, info, tools, out_tx, running) {
                        sink.send(reply.to_string()).await?;
                    }
                }
            },
        }
    }
    Ok(())
}

/// Parses one incoming line; spawns work or returns an immediate JSON-RPC error reply to write
/// directly on `sink` (never awaiting `out_tx` from the `out_rx`-owning task, P2).
fn handle_line(
    line: &str,
    info: &Arc<ServerInfo>,
    tools: &Arc<dyn Tools>,
    out_tx: &mpsc::Sender<Value>,
    running: &mut InFlight,
) -> Option<Value> {
    if line.trim().is_empty() {
        return None;
    }
    let incoming = match read(line.as_bytes()) {
        Ok(incoming) => incoming,
        Err(unreadable) => return Some(unreadable.reply()),
    };
    if let Some(id) = cancelled_id(&incoming) {
        running.cancel(&id);
        return None;
    }
    let Incoming::Request(request) = &incoming else {
        return None;
    };
    let id = request.id.to_string();
    if running.contains(&id) {
        return Some(
            localixd_mcp::RpcError::new(
                localixd_mcp::error::INVALID_REQUEST,
                "duplicate in-flight request id",
            )
            .reply(Some(&request.id)),
        );
    }
    if running.len() >= MAX_IN_FLIGHT {
        return Some(
            localixd_mcp::RpcError::new(
                localixd_mcp::error::INTERNAL_ERROR,
                "too many concurrent requests",
            )
            .reply(Some(&request.id)),
        );
    }
    running.spawn(
        id,
        answer_request(
            Arc::clone(info),
            Arc::clone(tools),
            incoming,
            out_tx.clone(),
        ),
    );
    None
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
    out_tx: mpsc::Sender<Value>,
) {
    let lines = out_tx.clone();
    let notify = move |notification: Value| {
        let _full = lines.try_send(notification);
    };
    let server = Server {
        info: &info,
        tools: tools.as_ref(),
    };
    let answer = server.answer(incoming, None, &notify).await;
    match answer.body {
        Body::Reply(reply) | Body::Listen(reply) => {
            let _closed = out_tx.send(reply).await;
        }
        Body::Accepted => {}
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::panic, reason = "test code")]
mod tests {
    use super::*;
    use localixd_mcp::{Tool, ToolCall, ToolResult, UnknownTool};

    struct PanicTool;

    impl Tools for PanicTool {
        fn list(&self) -> Vec<Tool> {
            Vec::new()
        }

        fn call<'a>(
            &'a self,
            call: ToolCall,
            _progress: Option<&'a (dyn Fn(&str) + Send + Sync)>,
        ) -> std::pin::Pin<Box<dyn Future<Output = Result<ToolResult, UnknownTool>> + Send + 'a>>
        {
            Box::pin(async move {
                assert!(call.name != "boom", "simulated tool panic");
                Ok(ToolResult::text("ok"))
            })
        }
    }

    fn info() -> ServerInfo {
        ServerInfo {
            name: "test",
            title: "Test",
            version: "0",
            instructions: String::new(),
            extensions: Vec::new(),
        }
    }

    #[tokio::test]
    async fn burst_of_malformed_lines_past_out_queue_never_deadlocks() {
        let count = OUT_QUEUE + 32;
        let (in_tx, mut in_rx) = mpsc::channel::<std::io::Result<String>>(count);
        for _ in 0..count {
            in_tx.send(Ok("{bad json".to_owned())).await.unwrap();
        }
        drop(in_tx);
        let (out_tx, mut out_rx) = mpsc::channel::<String>(count);
        let sink = futures::sink::unfold(out_tx, |tx, line: String| async move {
            tx.send(line)
                .await
                .map_err(|_closed| std::io::Error::other("closed"))?;
            Ok::<_, std::io::Error>(tx)
        });
        let stream = futures::stream::poll_fn(move |cx| in_rx.poll_recv(cx));
        tokio::time::timeout(
            Duration::from_secs(5),
            run(
                info(),
                Arc::new(PanicTool),
                (Box::pin(sink), Box::pin(stream)),
            ),
        )
        .await
        .expect("loop deadlocked")
        .unwrap();
        let mut replies = 0;
        while out_rx.try_recv().is_ok() {
            replies += 1;
        }
        assert_eq!(replies, count);
    }

    #[tokio::test]
    async fn panicking_tool_task_reaps_cleanly_at_eof() {
        let (in_tx, mut in_rx) = mpsc::channel::<std::io::Result<String>>(4);
        in_tx
            .send(Ok(
                r#"{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"boom","arguments":{}}}"#
                    .to_owned(),
            ))
            .await
            .unwrap();
        drop(in_tx);
        let (out_tx, _out_rx) = mpsc::channel::<String>(4);
        let sink = futures::sink::unfold(out_tx, |tx, line: String| async move {
            tx.send(line)
                .await
                .map_err(|_closed| std::io::Error::other("closed"))?;
            Ok::<_, std::io::Error>(tx)
        });
        let stream = futures::stream::poll_fn(move |cx| in_rx.poll_recv(cx));
        tokio::time::timeout(
            Duration::from_secs(5),
            run(
                info(),
                Arc::new(PanicTool),
                (Box::pin(sink), Box::pin(stream)),
            ),
        )
        .await
        .expect("EOF hung after task panic")
        .unwrap();
    }
}
