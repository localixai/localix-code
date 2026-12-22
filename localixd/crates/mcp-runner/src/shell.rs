//! `bash` tool executed through `localixd`'s `_ai.localix/terminals/*`: respects
//! `terminals.shell` in `access.toml`, runs in the active working directory by default, supports
//! `run_in_background: true` and automatic background handoff on timeout (killing `sleep` commands
//! instead), kills the process group on cancellation via an RAII drop guard, formats output with
//! repeat collapsing and asymmetric head/tail limits, and emits 5-second progress updates.

use std::fmt::Write as _;
use std::time::Instant;

use localixd_contracts::ext::terminal_read::{TerminalsTextResult, TerminalsWaitResult};
use localixd_contracts::ext::terminals::TerminalsOpenResult;
use localixd_mcp::output::{FormattedOutput, Outcome, format_shell_output, format_shell_report};
use localixd_mcp::text::last_non_empty_line;
use localixd_mcp::{Progress, ToolResult};
use serde_json::{Value, json};

use crate::client::{ClientHandle, RpcCallError};
use crate::files::resolve_workdir;
use crate::paths;
use crate::pool::Target;
use crate::terminals::find;

/// Terminal width for non-interactive commands (maximum `Cells`, minimizing line wrapping).
const SHELL_COLS: u64 = 1000;
/// Terminal height for non-interactive commands.
const SHELL_ROWS: u64 = 50;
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
    let dir = resolve_workdir(target, req.workdir)?;
    let started = Instant::now();
    let id = open_command(target, &dir, req.command).await?;
    let shown = paths::shown(target.paths(), &dir, target.base_dir());
    let label = match target.remote_label() {
        Some(host) => format!("{shown} (on {host})"),
        None => shown.clone(),
    };
    let mut reply = Reply {
        target,
        req,
        shown,
        label,
        elapsed_ms: elapsed_ms(started),
    };
    if reply.req.run_in_background {
        return Ok(reply.running(&id, "", None));
    }
    let guard = TerminalGuard::new(target.client.clone(), id.clone());
    let timeout_secs = reply.req.timeout_secs;
    let outcome = wait_for_exit(&target.client, &id, timeout_secs, progress).await?;
    let output = read_output(&target.client, &id).await?;
    reply.elapsed_ms = elapsed_ms(started);
    if outcome != Outcome::TimedOut || starts_with_sleep(reply.req.command) {
        guard.close().await;
        return Ok(reply.completed(&output, outcome));
    }
    guard.disarm();
    Ok(reply.running(&id, &output, Some(timeout_secs)))
}

/// Runs `command` by the computer's shell in `dir`, in a terminal of its own: the terminal's id.
pub(crate) async fn open_command(
    target: &Target,
    dir: &str,
    command: &str,
) -> Result<String, RpcCallError> {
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
    Ok(opened.terminal_id.as_str().to_owned())
}

fn elapsed_ms(started: Instant) -> u64 {
    u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX)
}

/// What `bash` answers of a command, whether it ended or runs on.
struct Reply<'a> {
    target: &'a Target,
    req: BashRequest<'a>,
    /// The folder it runs in, as it is shown.
    shown: String,
    /// That folder, and the computer when it is a remote one.
    label: String,
    elapsed_ms: u64,
}

impl Reply<'_> {
    fn completed(&self, output: &str, outcome: Outcome) -> ToolResult {
        let output = format_shell_output(output, outcome.succeeded());
        let timeout_secs = self.req.timeout_secs;
        let report =
            format_shell_report(outcome, self.elapsed_ms, &self.label, &output, timeout_secs);
        let status = match outcome {
            Outcome::Exited(_) => "exited",
            Outcome::Signalled(_) => "signalled",
            Outcome::TimedOut => "timed_out",
        };
        let answer = if outcome.code().is_some() {
            ToolResult::text(report)
        } else {
            ToolResult::error(report)
        };
        answer.with_structured(self.structured(status, outcome.code(), None, &output))
    }

    /// The command left running as the job `job_id`, at once or after `after_secs`.
    fn running(&self, job_id: &str, output: &str, after_secs: Option<u64>) -> ToolResult {
        let output = format_shell_output(output, true);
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
        if let Some(desc) = self.req.description {
            let _infallible = writeln!(out, "Description: {desc}");
        }
        let _infallible = write!(out, "Directory: {}", self.label);
        if !output.text.is_empty() {
            let _infallible = write!(out, "\nOutput:\n{}", output.text);
        }
        ToolResult::text(out).with_structured(self.structured(
            "running",
            None,
            Some(job_id),
            &output,
        ))
    }

    fn structured(
        &self,
        status: &str,
        exit_code: Option<i64>,
        job_id: Option<&str>,
        output: &FormattedOutput,
    ) -> Value {
        json!({
            "kind": "bash",
            "command": self.req.command,
            "directory": self.shown,
            "computer": self.target.remote_label(),
            "status": status,
            "exit_code": exit_code,
            "job_id": job_id,
            "elapsed_ms": self.elapsed_ms,
            "total_lines": output.total_lines,
            "truncated": output.cut,
            "output": output.text,
        })
    }
}

fn starts_with_sleep(command: &str) -> bool {
    let trimmed = command.trim_start();
    trimmed
        .strip_prefix("sleep")
        .is_some_and(|rest| rest.is_empty() || rest.starts_with(char::is_whitespace))
}

/// Waits at most `timeout_secs` for a terminal's program to end, and says how it ended.
pub(crate) async fn wait_for_exit(
    client: &ClientHandle,
    terminal_id: &str,
    timeout_secs: u64,
    progress: Option<&Progress<'_>>,
) -> Result<Outcome, RpcCallError> {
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
            return match waited.exit {
                Some(code) => Ok(Outcome::Exited(i64::from(code))),
                None => killed(client, terminal_id).await,
            };
        }
        remaining_ms = remaining_ms.saturating_sub(slice_ms);
        if remaining_ms == 0 {
            return Ok(Outcome::TimedOut);
        }
        if let Some(report) = progress {
            let screen = read_screen(client, terminal_id).await.unwrap_or_default();
            let line = last_non_empty_line(&screen);
            report(if line.is_empty() { "running..." } else { &line });
        }
    }
}

/// A program that ended with no exit code, with the signal its terminal's entry names.
async fn killed(client: &ClientHandle, terminal_id: &str) -> Result<Outcome, RpcCallError> {
    let exited = match find(client, terminal_id).await {
        Err(error) if error.disconnected => return Err(error),
        Err(_) | Ok(None) => None,
        Ok(Some(entry)) => entry.exited,
    };
    let signal = exited.and_then(|end| end.signal);
    Ok(Outcome::Signalled(signal.map(i64::from)))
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
