//! One-shot `shell` tool executed through `localixd`'s `_ai.localix/terminals/*`: respects
//! `terminals.shell` in `access.toml`, runs in the active working directory by default, kills the
//! entire process group on timeout or cancellation via an RAII drop guard, strips ANSI via
//! `libghostty-vt`, formats output with repeat collapsing and asymmetric head/tail limits, and
//! emits 5-second progress updates when requested.

use std::time::Instant;

use localixd_contracts::ext::terminal_read::{TerminalsTextResult, TerminalsWaitResult};
use localixd_contracts::ext::terminals::TerminalsOpenResult;
use localixd_mcp::output::{format_shell_output, format_shell_report};
use localixd_mcp::text::{last_non_empty_line, resolve_path, shown_path};
use localixd_mcp::{Progress, ToolResult};
use serde_json::json;

use crate::client::{ClientHandle, RpcCallError};
use crate::pool::Target;

/// Terminal width for one-shot commands (maximum `Cells`, minimizing line wrapping).
const SHELL_COLS: u64 = 1000;
/// Terminal height for one-shot commands.
const SHELL_ROWS: u64 = 50;
/// Maximum scrollback rows read at command completion.
const MAX_HISTORY_LINES: u64 = 10_000;
/// Progress reporting interval in milliseconds when the client passed a `progressToken`.
const PROGRESS_SLICE_MS: u64 = 5_000;

/// Closes the temporary terminal on drop if the call is aborted (`notifications/cancelled`) or
/// returns early, terminating its process group on the target machine.
struct TerminalGuard {
    client: ClientHandle,
    terminal_id: String,
    closed: bool,
}

impl TerminalGuard {
    fn new(client: ClientHandle, terminal_id: String) -> Self {
        Self {
            client,
            terminal_id,
            closed: false,
        }
    }

    async fn close(mut self) {
        self.closed = true;
        let _ignored = self
            .client
            .call(
                "_ai.localix/terminals/close",
                json!({ "terminalId": self.terminal_id }),
            )
            .await;
    }
}

impl Drop for TerminalGuard {
    fn drop(&mut self) {
        if !self.closed {
            self.client.fire(
                "_ai.localix/terminals/close",
                json!({ "terminalId": self.terminal_id }),
            );
        }
    }
}

pub(crate) async fn run(
    target: &Target,
    command: &str,
    cwd: Option<&str>,
    timeout_secs: u64,
    progress: Option<&Progress<'_>>,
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
                    "no active working directory or home directory: call `use_workspace` or pass \
                     `cwd` explicitly",
                ));
            }
        },
    };
    let started = Instant::now();
    let opened: TerminalsOpenResult = target
        .client
        .call_typed(
            "_ai.localix/terminals/open",
            json!({
                "source": { "kind": "shell", "command": command },
                "cwd": dir,
                "cols": SHELL_COLS,
                "rows": SHELL_ROWS,
            }),
        )
        .await?;
    let id = opened.terminal_id.as_str().to_owned();
    let guard = TerminalGuard::new(target.client.clone(), id.clone());
    let wait_outcome = wait_for_exit(&target.client, &id, timeout_secs, progress).await?;
    let output = read_output(&target.client, &id).await?;
    guard.close().await;
    let elapsed_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    let shown = shown_path(&dir, target.base_dir());
    let dir_label = match target.remote_label() {
        Some(host) => format!("{shown} (on {host})"),
        None => shown.clone(),
    };
    let report = format_shell_report(wait_outcome, elapsed_ms, &dir_label, &output, timeout_secs);
    let formatted = format_shell_output(&output, wait_outcome == Some(0));
    let structured = json!({
        "kind": "shell",
        "command": command,
        "directory": shown,
        "computer": target.remote_label(),
        "exit_code": wait_outcome,
        "timed_out": wait_outcome.is_none(),
        "elapsed_ms": elapsed_ms,
        "total_lines": formatted.total_lines,
        "truncated": formatted.cut,
        "output": formatted.text,
    });
    if wait_outcome.is_some() {
        Ok(ToolResult::text(report).with_structured(structured))
    } else {
        Ok(ToolResult::error(report).with_structured(structured))
    }
}

async fn wait_for_exit(
    client: &ClientHandle,
    terminal_id: &str,
    timeout_secs: u64,
    progress: Option<&Progress<'_>>,
) -> Result<Option<i64>, RpcCallError> {
    let mut remaining_ms = timeout_secs.saturating_mul(1000).clamp(1, 600_000);
    loop {
        let slice_ms = if progress.is_some() {
            remaining_ms.min(PROGRESS_SLICE_MS)
        } else {
            remaining_ms
        };
        let waited: TerminalsWaitResult = client
            .call_typed(
                "_ai.localix/terminals/wait",
                json!({
                    "terminalId": terminal_id,
                    "for": { "kind": "exited" },
                    "timeoutMs": slice_ms,
                }),
            )
            .await?;
        if waited.met {
            return Ok(Some(waited.exit.map_or(0, i64::from)));
        }
        remaining_ms = remaining_ms.saturating_sub(slice_ms);
        if remaining_ms == 0 {
            return Ok(None);
        }
        if let Some(report) = progress {
            let screen = read_screen(client, terminal_id).await.unwrap_or_default();
            let line = last_non_empty_line(&screen);
            report(if line.is_empty() { "running..." } else { &line });
        }
    }
}

async fn read_screen(client: &ClientHandle, terminal_id: &str) -> Result<String, RpcCallError> {
    let text: TerminalsTextResult = client
        .call_typed(
            "_ai.localix/terminals/text",
            json!({ "terminalId": terminal_id, "from": "screen" }),
        )
        .await?;
    Ok(text.text)
}

async fn read_output(client: &ClientHandle, terminal_id: &str) -> Result<String, RpcCallError> {
    let text: TerminalsTextResult = client
        .call_typed(
            "_ai.localix/terminals/text",
            json!({
                "terminalId": terminal_id,
                "from": "history",
                "lines": MAX_HISTORY_LINES,
            }),
        )
        .await?;
    Ok(text.text)
}
