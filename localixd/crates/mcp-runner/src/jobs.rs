//! Background jobs and condition monitor MCP tool (`jobs`) backed by `localixd`'s
//! `_ai.localix/terminals/*`: stateless on `code-mcp`, survives server restarts, and supports
//! `list`, `read`, `wait`, `stop`, and `monitor`.

use std::fmt::Write as _;
use std::time::{Duration, Instant};

use localixd_contracts::ext::terminal_read::TerminalsTextResult;
use localixd_contracts::ext::terminals::{TerminalEntry, TerminalSource, TerminalsListResult};
use localixd_contracts::wire::OpenKind;
use localixd_mcp::output::{Outcome, format_shell_output};
use localixd_mcp::text::truncate_output;
use localixd_mcp::{Progress, ToolResult};
use serde_json::json;

use crate::client::RpcCallError;
use crate::files::resolve_workdir;
use crate::pool::Target;
use crate::shell::{TerminalGuard, open_command, read_output, wait_for_exit};
use crate::terminals::find;

/// Maximum seconds one single monitor check invocation may run before being terminated.
const MAX_CHECK_SECS: u64 = 30;
/// Maximum lines of the last monitor check included in the final report.
const MONITOR_TAIL_LINES: usize = 40;

pub(crate) async fn list(target: &Target) -> Result<ToolResult, RpcCallError> {
    let answer: TerminalsListResult = target
        .client
        .call_typed("_ai.localix/terminals/list", json!({}))
        .await?;
    if answer.terminals.is_empty() {
        return Ok(ToolResult::text("No running or finished jobs."));
    }
    let mut out = String::new();
    for entry in answer.terminals {
        let state = entry_state(&entry);
        let label = entry_label(&entry);
        let _infallible = writeln!(
            out,
            "{}  [{state}]  cwd: {}{}",
            entry.terminal_id.as_str(),
            entry.cwd,
            label.map_or(String::new(), |cmd| format!("  cmd: {cmd}"))
        );
    }
    if out.ends_with('\n') {
        let _popped = out.pop();
    }
    Ok(ToolResult::text(out))
}

pub(crate) async fn read(
    target: &Target,
    job_id: &str,
    lines: u64,
) -> Result<ToolResult, RpcCallError> {
    let answer: TerminalsTextResult = target
        .client
        .call_typed(
            "_ai.localix/terminals/text",
            json!({ "terminalId": job_id, "from": "history", "lines": lines }),
        )
        .await?;
    let status = find(&target.client, job_id)
        .await?
        .map_or_else(|| "unknown".to_owned(), |entry| entry_state(&entry));
    let shown = truncate_output(&answer.text);
    let mut out = format!("job_id: {job_id}\nstatus: {status}\nOutput:");
    if !shown.is_empty() {
        out.push('\n');
        out.push_str(&shown);
    }
    Ok(ToolResult::text(out))
}

pub(crate) async fn wait(
    target: &Target,
    job_id: &str,
    timeout_secs: u64,
    progress: Option<&Progress<'_>>,
) -> Result<ToolResult, RpcCallError> {
    let started = Instant::now();
    let outcome = wait_for_exit(&target.client, job_id, timeout_secs, progress).await?;
    let raw = read_output(&target.client, job_id).await?;
    let elapsed_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    let formatted = format_shell_output(&raw, outcome.succeeded());
    let mut out = String::new();
    let _infallible = writeln!(out, "job_id: {job_id}");
    match outcome {
        Outcome::Exited(code) => {
            let _infallible = writeln!(out, "status: exited ({code})");
        }
        Outcome::Signalled(Some(signal)) => {
            let _infallible = writeln!(out, "status: signalled ({signal})");
        }
        Outcome::Signalled(None) => {
            let _infallible = writeln!(out, "status: ended without an exit code");
        }
        Outcome::TimedOut => {
            let _infallible = writeln!(out, "status: running (still active after {timeout_secs}s)");
        }
    }
    let _infallible = writeln!(out, "waited_ms: {elapsed_ms}");
    out.push_str("Output:");
    if !formatted.text.is_empty() {
        out.push('\n');
        out.push_str(&formatted.text);
    }
    Ok(ToolResult::text(out))
}

pub(crate) async fn stop(target: &Target, job_id: &str) -> Result<ToolResult, RpcCallError> {
    target
        .client
        .call(
            "_ai.localix/terminals/close",
            json!({ "terminalId": job_id }),
        )
        .await?;
    Ok(ToolResult::text(format!("stopped {job_id}")))
}

pub(crate) async fn monitor(
    target: &Target,
    command: &str,
    workdir: Option<&str>,
    every_secs: u64,
    timeout_secs: u64,
    progress: Option<&Progress<'_>>,
) -> Result<ToolResult, RpcCallError> {
    let dir = resolve_workdir(target, workdir)?;
    let started = Instant::now();
    let deadline = started + Duration::from_secs(timeout_secs);
    let interval = Duration::from_secs(every_secs);
    let check_cap = every_secs.clamp(1, MAX_CHECK_SECS);
    let mut checks = 0_u64;

    loop {
        checks = checks.saturating_add(1);
        let remaining_secs = deadline
            .saturating_duration_since(Instant::now())
            .as_secs()
            .max(1);
        let step_timeout = check_cap.min(remaining_secs);
        let (outcome, output) = run_one_check(target, &dir, command, step_timeout).await?;
        let tail = tail_lines(&output, MONITOR_TAIL_LINES);
        if outcome.succeeded() {
            let elapsed = format_elapsed(started.elapsed());
            return Ok(ToolResult::text(monitor_report(
                &format!("met after {checks} check(s) ({elapsed})"),
                outcome,
                &tail,
            )));
        }
        if matches!(outcome, Outcome::Exited(126 | 127)) {
            return Ok(ToolResult::error(monitor_report(
                "could not run check command",
                outcome,
                &tail,
            )));
        }
        let now = Instant::now();
        if now >= deadline {
            let elapsed = format_elapsed(started.elapsed());
            return Ok(ToolResult::error(monitor_report(
                &format!("timed out after {checks} check(s) ({elapsed})"),
                outcome,
                &tail,
            )));
        }
        if let Some(report) = progress {
            let ended = match outcome {
                Outcome::Exited(code) => format!("exited {code}"),
                Outcome::Signalled(Some(signal)) => format!("was killed by signal {signal}"),
                Outcome::Signalled(None) => "was killed".to_owned(),
                Outcome::TimedOut => "timed out".to_owned(),
            };
            report(&format!(
                "check #{checks} {ended}; retrying in {every_secs}s"
            ));
        }
        let sleep_for = interval.min(deadline.saturating_duration_since(now));
        tokio::time::sleep(sleep_for).await;
    }
}

async fn run_one_check(
    target: &Target,
    dir: &str,
    command: &str,
    timeout_secs: u64,
) -> Result<(Outcome, String), RpcCallError> {
    let id = open_command(target, dir, command).await?;
    let guard = TerminalGuard::new(target.client.clone(), id.clone());
    let outcome = wait_for_exit(&target.client, &id, timeout_secs, None).await?;
    let output = read_output(&target.client, &id).await?;
    guard.close().await;
    Ok((outcome, output))
}

/// Whether a terminal's program runs, or how it ended.
pub(crate) fn entry_state(entry: &TerminalEntry) -> String {
    match entry.exited {
        Some(end) => match (end.code, end.signal) {
            (Some(code), _) => format!("exited ({})", i64::from(code)),
            (None, Some(sig)) => format!("signalled ({})", i64::from(sig)),
            (None, None) => "exited".to_owned(),
        },
        None => "running".to_owned(),
    }
}

fn entry_label(entry: &TerminalEntry) -> Option<&str> {
    if let OpenKind::Known(TerminalSource::Shell { command: Some(cmd) }) = &entry.source {
        return Some(cmd.as_str());
    }
    entry.title.as_deref()
}

fn format_elapsed(duration: Duration) -> String {
    let tenths = duration.as_millis() / 100;
    format!("{}.{}s", tenths / 10, tenths % 10)
}

fn tail_lines(text: &str, max_lines: usize) -> String {
    let lines: Vec<&str> = text.trim_end_matches(['\n', '\r']).lines().collect();
    let skip = lines.len().saturating_sub(max_lines);
    lines.into_iter().skip(skip).collect::<Vec<_>>().join("\n")
}

fn monitor_report(headline: &str, last: Outcome, output: &str) -> String {
    let mut out = format!("Monitor: {headline}");
    match last {
        Outcome::Exited(code) => {
            let _infallible = write!(out, "\nLast exit code: {code}");
        }
        Outcome::Signalled(Some(signal)) => {
            let _infallible = write!(out, "\nLast check killed by signal: {signal}");
        }
        Outcome::Signalled(None) => out.push_str("\nLast check killed: it ended without a code"),
        Outcome::TimedOut => {}
    }
    if !output.is_empty() {
        let _infallible = write!(out, "\nOutput:\n{output}");
    }
    out
}
