//! Persistent interactive terminal MCP tools (`--tools full`) backed by `localixd`'s
//! `_ai.localix/terminals/*`.

use std::fmt::Write as _;

use localixd_contracts::ext::terminal_read::{
    TerminalWaitUntil, TerminalsSnapshotResult, TerminalsTextResult, TerminalsWaitResult,
};
use localixd_contracts::ext::terminals::{TerminalsListResult, TerminalsOpenResult};
use localixd_contracts::wire::Open;
use localixd_mcp::ToolResult;
use localixd_mcp::catalog::WaitKind;
use localixd_mcp::text::{resolve_path, truncate_output};
use serde_json::{Value, json};

use crate::client::RpcCallError;
use crate::pool::Target;

pub(crate) async fn open(
    target: &Target,
    cwd: Option<&str>,
    command: Option<&str>,
    cols: u64,
    rows: u64,
) -> Result<ToolResult, RpcCallError> {
    let dir = match cwd {
        Some(raw) => match resolve_path(raw, target.base_dir(), target.info.home.as_deref()) {
            Ok(path) => path,
            Err(why) => return Ok(ToolResult::error(why)),
        },
        None => match target.base_dir() {
            Some(base) => base.to_owned(),
            None => {
                return Ok(ToolResult::error(
                    "no active working directory or home directory: call `workspace(action=\"use\")` \
                     or pass `workdir` explicitly",
                ));
            }
        },
    };
    let source = match command {
        Some(cmd) => json!({ "kind": "shell", "command": cmd }),
        None => json!({ "kind": "shell" }),
    };
    let opened: TerminalsOpenResult = target
        .client
        .call_typed(
            "_ai.localix/terminals/open",
            json!({
                "source": source,
                "cwd": dir,
                "cols": cols,
                "rows": rows,
            }),
        )
        .await?;
    let tid = opened.terminal_id.as_str();
    Ok(
        ToolResult::text(format!("terminal_id: {tid}\ncwd: {dir}")).with_structured(json!({
            "kind": "terminal",
            "terminal_id": tid,
            "cwd": dir,
            "computer": target.remote_label(),
            "title": command.unwrap_or("shell"),
            "exited": false,
            "output": "",
        })),
    )
}

pub(crate) async fn input(
    target: &Target,
    terminal_id: &str,
    text: Option<&str>,
    key: Option<&str>,
    ctrl: bool,
) -> Result<ToolResult, RpcCallError> {
    let mut events: Vec<Value> = Vec::new();
    if let Some(text) = text {
        events.push(json!({ "type": "text", "text": text }));
    }
    if let Some(key) = key {
        let code = normalize_key_code(key);
        let mut event = json!({ "type": "key", "code": code });
        if ctrl && let Some(obj) = event.as_object_mut() {
            obj.insert("mods".to_owned(), json!({ "ctrl": true }));
        }
        events.push(event);
    }
    let _ack = target
        .client
        .call(
            "_ai.localix/terminals/input",
            json!({ "terminalId": terminal_id, "events": events }),
        )
        .await?;
    Ok(ToolResult::text("sent"))
}

pub(crate) async fn wait(
    target: &Target,
    terminal_id: &str,
    kind: WaitKind,
    timeout_secs: u64,
) -> Result<ToolResult, RpcCallError> {
    let wait_for = match kind {
        WaitKind::Settled { text, after_input } => match text {
            Some(needle) => {
                json!({ "kind": "settled", "text": needle, "afterInput": after_input })
            }
            None => json!({ "kind": "settled" }),
        },
        WaitKind::Text(needle) => json!({ "kind": "text", "text": needle }),
        WaitKind::Prompt => json!({ "kind": "prompt" }),
        WaitKind::CommandEnded => json!({ "kind": "commandEnded" }),
        WaitKind::Exited => json!({ "kind": "exited" }),
    };
    let timeout_ms = timeout_secs.saturating_mul(1000).clamp(1, 600_000);
    let answer: TerminalsWaitResult = target
        .client
        .call_typed(
            "_ai.localix/terminals/wait",
            json!({
                "terminalId": terminal_id,
                "for": wait_for,
                "timeoutMs": timeout_ms,
            }),
        )
        .await?;
    let mut out = format!("met: {}", answer.met);
    if let Some(until) = answer.until {
        let label = match until {
            Open::Known(TerminalWaitUntil::Matched) => "matched",
            Open::Known(TerminalWaitUntil::Exited) => "exited",
            Open::Known(TerminalWaitUntil::Finished) => "finished",
            Open::Known(TerminalWaitUntil::Settled) => "settled",
            Open::Known(TerminalWaitUntil::Asking) => "asking",
            Open::Known(TerminalWaitUntil::Running) => "running",
            Open::Known(TerminalWaitUntil::Deadline) => "deadline",
            Open::Unknown(ref other) => other.as_str(),
        };
        let _infallible = write!(out, "\nuntil: {label}");
    }
    if let Some(exit) = answer.exit {
        let _infallible = write!(out, "\nexit: {}", i64::from(exit));
    }
    if let Some(took) = answer.took_ms {
        let _infallible = write!(out, "\ntook_ms: {}", u64::from(took));
    }
    Ok(ToolResult::text(out))
}

pub(crate) async fn read(
    target: &Target,
    terminal_id: &str,
    history: bool,
    lines: u64,
) -> Result<ToolResult, RpcCallError> {
    let params = if history {
        json!({ "terminalId": terminal_id, "from": "history", "lines": lines })
    } else {
        json!({ "terminalId": terminal_id, "from": "screen" })
    };
    let answer: TerminalsTextResult = target
        .client
        .call_typed("_ai.localix/terminals/text", params)
        .await?;
    let shown = truncate_output(&answer.text);
    Ok(ToolResult::text(shown.clone()).with_structured(json!({
        "kind": "terminal",
        "terminal_id": terminal_id,
        "computer": target.remote_label(),
        "exited": false,
        "output": shown,
    })))
}

pub(crate) async fn snapshot(
    target: &Target,
    terminal_id: &str,
) -> Result<ToolResult, RpcCallError> {
    let answer: TerminalsSnapshotResult = target
        .client
        .call_typed(
            "_ai.localix/terminals/snapshot",
            json!({ "terminalId": terminal_id }),
        )
        .await?;
    let frame = serde_json::to_value(&answer.frame).unwrap_or(Value::Null);
    let summary = format!(
        "snapshot {terminal_id} ({}x{})",
        u64::from(answer.frame.cols),
        u64::from(answer.frame.rows)
    );
    Ok(ToolResult::text(summary).with_structured(json!({
        "kind": "terminal",
        "terminal_id": terminal_id,
        "computer": target.remote_label(),
        "exited": answer.frame.ended.is_some(),
        "frame": frame,
    })))
}

pub(crate) async fn list(target: &Target) -> Result<ToolResult, RpcCallError> {
    let answer: TerminalsListResult = target
        .client
        .call_typed("_ai.localix/terminals/list", json!({}))
        .await?;
    if answer.terminals.is_empty() {
        return Ok(ToolResult::text("No open terminals."));
    }
    let mut out = String::new();
    for entry in answer.terminals {
        let state = match entry.exited {
            Some(end) => match (end.code, end.signal) {
                (Some(code), _) => format!("exited ({})", i64::from(code)),
                (None, Some(sig)) => format!("signalled ({})", i64::from(sig)),
                (None, None) => "exited".to_owned(),
            },
            None => "running".to_owned(),
        };
        let _infallible = writeln!(
            out,
            "{}  [{}]  cwd: {}{}",
            entry.terminal_id.as_str(),
            state,
            entry.cwd,
            entry
                .title
                .as_deref()
                .map_or(String::new(), |t| format!("  title: {t}"))
        );
    }
    if out.ends_with('\n') {
        let _popped = out.pop();
    }
    Ok(ToolResult::text(out))
}

pub(crate) async fn close(target: &Target, terminal_id: &str) -> Result<ToolResult, RpcCallError> {
    let _ack = target
        .client
        .call(
            "_ai.localix/terminals/close",
            json!({ "terminalId": terminal_id }),
        )
        .await?;
    Ok(ToolResult::text(format!("closed {terminal_id}")))
}

fn normalize_key_code(key: &str) -> String {
    if key.len() == 1
        && let Some(ch) = key.chars().next()
        && ch.is_ascii_alphabetic()
    {
        return format!("Key{}", ch.to_ascii_uppercase());
    }
    key.to_owned()
}
