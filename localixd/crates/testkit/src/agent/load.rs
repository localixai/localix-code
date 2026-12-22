//! Turns a bench asks for (`localixd-bench`'s `compare`): many updates said at once, as an agent
//! that runs many tools says them (`flood <n> <bytes>`), and words each carrying the moment it was
//! said (`stamps <n> <gapMs>`), so who reads them can tell how late each came.

use super::error::RpcError;
use super::script::Stop;
use super::turn::Turn;
use serde_json::{Value, json};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// `count` finished tool calls, each with `bytes` of output, one after another with no pause.
pub(super) async fn flood(turn: &Turn, count: u32, bytes: usize) -> Result<Stop, RpcError> {
    let output = "line of a program's output\n".repeat(bytes.div_ceil(27));
    for index in 0..count {
        if turn.abort.aborted() {
            return Ok(Stop::Cancelled);
        }
        turn.send(call(index, output.get(..bytes).unwrap_or(&output)))
            .await?;
    }
    Ok(Stop::EndTurn)
}

/// A finished tool call with its input and output, as agents send one.
fn call(index: u32, output: &str) -> Value {
    json!({
        "sessionUpdate": "tool_call_update",
        "toolCallId": format!("call-{index}"),
        "title": "Run a program",
        "kind": "execute",
        "status": "completed",
        "rawInput": { "command": "make", "cwd": "/work" },
        "content": [{ "type": "content", "content": { "type": "text", "text": output } }],
    })
}

/// `count` words of one message, `gap` apart, each the moment it was said in microseconds since
/// the Unix epoch.
pub(super) async fn stamps(turn: &Turn, count: u32, gap: Duration) -> Result<Stop, RpcError> {
    let message_id = turn.id_of('a');
    for _ in 0..count {
        if turn.abort.aborted() {
            return Ok(Stop::Cancelled);
        }
        let said = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |since| since.as_micros());
        turn.send(json!({
            "sessionUpdate": "agent_message_chunk",
            "messageId": message_id,
            "content": { "type": "text", "text": format!("{said} ") },
        }))
        .await?;
        tokio::time::sleep(gap).await;
    }
    Ok(Stop::EndTurn)
}
