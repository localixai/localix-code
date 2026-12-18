//! Unit tests for the concurrent MCP stdio message loop.

#![allow(clippy::unwrap_used, clippy::panic, reason = "test code")]

use std::sync::Arc;
use std::time::Duration;

use localixd_mcp::{NoResources, ServerInfo, Tool, ToolCall, ToolResult, Tools, UnknownTool};
use tokio::sync::mpsc;

use super::{OUT_QUEUE, run};

struct PanicTool;

impl Tools for PanicTool {
    fn list(&self) -> Vec<Tool> {
        Vec::new()
    }

    fn call<'a>(
        &'a self,
        call: ToolCall,
        _progress: Option<&'a (dyn Fn(&str) + Send + Sync)>,
    ) -> std::pin::Pin<Box<dyn Future<Output = Result<ToolResult, UnknownTool>> + Send + 'a>> {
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
        has_resources: false,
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
            Arc::new(NoResources),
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
            Arc::new(NoResources),
            (Box::pin(sink), Box::pin(stream)),
        ),
    )
    .await
    .expect("EOF hung after task panic")
    .unwrap();
}
