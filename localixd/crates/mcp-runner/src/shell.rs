//! `bash` tool executed through `localixd`'s `_ai.localix/terminals/*`: respects
//! `terminals.shell` in `access.toml`, runs in the active working directory by default, supports
//! `run_in_background: true` and automatic background handoff on timeout (killing `sleep` commands
//! instead), kills the process group on cancellation via an RAII drop guard, formats output with
//! repeat collapsing and asymmetric head/tail limits, and emits 5-second progress updates.

use std::fmt::Write as _;
use std::time::Instant;

use localixd_contracts::ext::terminal_read::{TerminalsTextResult, TerminalsWaitResult};
use localixd_contracts::ext::terminals::TerminalsOpenResult;
use localixd_mcp::output::{format_shell_output, format_shell_report};
use localixd_mcp::text::{last_non_empty_line, shown_path};
use localixd_mcp::{Progress, ToolResult};
use serde_json::json;

use crate::client::{ClientHandle, RpcCallError};
use crate::files::resolve_workdir;
use crate::pool::Target;

/// Terminal width for non-interactive commands (maximum `Cells`, minimizing line wrapping).
pub(crate) const SHELL_COLS: u64 = 1000;
/// Terminal height for non-interactive commands.
pub(crate) const SHELL_ROWS: u64 = 50;
/// Maximum scrollback rows read at command completion.
pub(crate) const MAX_HISTORY_LINES: u64 = 10_000;
/// Progress reporting interval in milliseconds when the client passed a `progressToken`.
const PROGRESS_SLICE_MS: u64 = 5_000;

/// Closes the temporary terminal on drop if the call is aborted (`notifications/cancelled`) or
/// returns early, terminating its process group on the target machine.
pub(crate) struct TerminalGuard {
    client: ClientHandle,
    terminal_id: String,
    active: bool,
}

impl TerminalGuard {
    pub(crate) const fn new(client: ClientHandle, terminal_id: String) -> Self {
        Self {
            client,
            terminal_id,
            active: true,
        }
    }

    /// Leaves the terminal running in `localixd` when handing it off to `jobs`.
    pub(crate) fn disarm(mut self) {
        self.active = false;
    }

    pub(crate) async fn close(mut self) {
        self.active = false;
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
        if self.active {
            self.client.fire(
                "_ai.localix/terminals/close",
                json!({ "terminalId": self.terminal_id }),
            );
        }
    }
}

pub(crate) struct BashRequest<'a> {
    pub(crate) command: &'a str,
    pub(crate) workdir: Option<&'a str>,
    pub(crate) timeout_secs: u64,
    pub(crate) run_in_background: bool,
    pub(crate) description: Option<&'a str>,
}

pub(crate) async fn run(
    target: &Target,
    req: BashRequest<'_>,
    progress: Option<&Progress<'_>>,
) -> Result<ToolResult, RpcCallError> {
    let dir = match resolve_workdir(target, req.workdir) {
        Ok(path) => path,
        Err(why) => return Ok(ToolResult::error(why)),
    };
    let started = Instant::now();
    let opened: TerminalsOpenResult = target
        .client
        .call_typed(
            "_ai.localix/terminals/open",
            json!({
                "source": { "kind": "shell", "command": req.command },
                "cwd": dir,
                "cols": SHELL_COLS,
                "rows": SHELL_ROWS,
            }),
        )
        .await?;
    let id = opened.terminal_id.as_str().to_owned();
    let shown = shown_path(&dir, target.base_dir());
    let dir_label = match target.remote_label() {
        Some(host) => format!("{shown} (on {host})"),
        None => shown.clone(),
    };
    if req.run_in_background {
        let elapsed_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
        return Ok(background_reply(
            target, &req, &id, &shown, &dir_label, elapsed_ms, "", None,
        ));
    }
    let guard = TerminalGuard::new(target.client.clone(), id.clone());
    let wait_outcome = wait_for_exit(&target.client, &id, req.timeout_secs, progress).await?;
    let output = read_output(&target.client, &id).await?;
    let elapsed_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    if let Some(code) = wait_outcome {
        guard.close().await;
        return Ok(completed_reply(
            target,
            &req,
            &shown,
            &dir_label,
            elapsed_ms,
            &output,
            Some(code),
        ));
    }
    if starts_with_sleep(req.command) {
        guard.close().await;
        return Ok(completed_reply(
            target, &req, &shown, &dir_label, elapsed_ms, &output, None,
        ));
    }
    guard.disarm();
    Ok(background_reply(
        target,
        &req,
        &id,
        &shown,
        &dir_label,
        elapsed_ms,
        &output,
        Some(req.timeout_secs),
    ))
}

fn completed_reply(
    target: &Target,
    req: &BashRequest<'_>,
    shown: &str,
    dir_label: &str,
    elapsed_ms: u64,
    output: &str,
    exit_code: Option<i64>,
) -> ToolResult {
    let report = format_shell_report(exit_code, elapsed_ms, dir_label, output, req.timeout_secs);
    let formatted = format_shell_output(output, exit_code == Some(0));
    let status = if exit_code.is_some() {
        "exited"
    } else {
        "timed_out"
    };
    let structured = json!({
        "kind": "bash",
        "command": req.command,
        "directory": shown,
        "computer": target.remote_label(),
        "status": status,
        "exit_code": exit_code,
        "job_id": serde_json::Value::Null,
        "elapsed_ms": elapsed_ms,
        "total_lines": formatted.total_lines,
        "truncated": formatted.cut,
        "output": formatted.text,
    });
    if exit_code.is_some() {
        ToolResult::text(report).with_structured(structured)
    } else {
        ToolResult::error(report).with_structured(structured)
    }
}

#[allow(
    clippy::too_many_arguments,
    reason = "builds one bash background reply"
)]
fn background_reply(
    target: &Target,
    req: &BashRequest<'_>,
    job_id: &str,
    shown: &str,
    dir_label: &str,
    elapsed_ms: u64,
    raw_output: &str,
    after_secs: Option<u64>,
) -> ToolResult {
    let formatted = format_shell_output(raw_output, true);
    let mut out = String::new();
    match after_secs {
        Some(secs) => {
            let _infallible = writeln!(
                out,
                "Still running after: {secs}s (moved to background; inspect with `jobs`)"
            );
        }
        None => {
            let _infallible = writeln!(out, "Started in background (inspect with `jobs`)");
        }
    }
    let _infallible = writeln!(out, "job_id: {job_id}");
    if let Some(desc) = req.description {
        let _infallible = writeln!(out, "Description: {desc}");
    }
    let _infallible = writeln!(out, "Directory: {dir_label}");
    if !formatted.text.is_empty() {
        out.push_str("Output:\n");
        out.push_str(&formatted.text);
    } else if out.ends_with('\n') {
        let _popped = out.pop();
    }
    ToolResult::text(out).with_structured(json!({
        "kind": "bash",
        "command": req.command,
        "directory": shown,
        "computer": target.remote_label(),
        "status": "running",
        "exit_code": serde_json::Value::Null,
        "job_id": job_id,
        "elapsed_ms": elapsed_ms,
        "total_lines": formatted.total_lines,
        "truncated": formatted.cut,
        "output": formatted.text,
    }))
}

fn starts_with_sleep(command: &str) -> bool {
    let trimmed = command.trim_start();
    trimmed
        .strip_prefix("sleep")
        .is_some_and(|rest| rest.is_empty() || rest.starts_with(char::is_whitespace))
}

pub(crate) async fn wait_for_exit(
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

pub(crate) async fn read_output(
    client: &ClientHandle,
    terminal_id: &str,
) -> Result<String, RpcCallError> {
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
