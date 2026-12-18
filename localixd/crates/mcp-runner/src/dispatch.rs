//! Implements [`localixd_mcp::Tools`] over any [`ComputerPool`]: validates tool arguments,
//! resolves the target computer with its active working directory, executes the call, and evicts
//! broken connections automatically.

use std::fmt::Write as _;

use localixd_mcp::catalog::{self, Invocation, Refusal, ToolSet};
use localixd_mcp::{Calling, Progress, Tool, ToolCall, ToolResult, Tools, UnknownTool};

use crate::client::RpcCallError;
use crate::pool::{ComputerPool, Target};
use crate::{files, shell, terminals, workspace};

/// MCP tool provider backed by any [`ComputerPool`] of `localixd serve` computers.
pub struct DaemonTools<P> {
    pool: P,
    tools: ToolSet,
    multi_computer: bool,
}

impl<P> DaemonTools<P> {
    /// Creates a tool provider over `pool` exposing `tools` (and multi-computer routing when
    /// `multi_computer` is true).
    #[must_use]
    pub const fn new(pool: P, tools: ToolSet, multi_computer: bool) -> Self {
        Self {
            pool,
            tools,
            multi_computer,
        }
    }

    pub(crate) const fn pool(&self) -> &P {
        &self.pool
    }
}

impl<P: ComputerPool> DaemonTools<P> {
    async fn execute(
        &self,
        call: ToolCall,
        progress: Option<&Progress<'_>>,
    ) -> Result<ToolResult, UnknownTool> {
        let routed = match catalog::invocation(&call, self.tools, self.multi_computer) {
            Ok(routed) => routed,
            Err(Refusal::UnknownTool) => return Err(UnknownTool),
            Err(Refusal::BadArguments(why)) => return Ok(ToolResult::error(why)),
        };
        if routed.invocation == Invocation::ListComputers {
            return Ok(match self.pool.list_computers().await {
                Ok(text) => ToolResult::text(text),
                Err(why) => ToolResult::error(why),
            });
        }
        if let Invocation::UseWorkspace { project, path } = routed.invocation {
            return Ok(
                match workspace::use_workspace(&self.pool, routed.computer, project, path).await {
                    Ok(result) => result,
                    Err(error) => ToolResult::error(error.message),
                },
            );
        }
        let target = match self.pool.resolve(routed.computer).await {
            Ok(target) => target,
            Err(why) => return Ok(ToolResult::error(why)),
        };
        let outcome = run_on(&target, routed.invocation, progress).await;
        match outcome {
            Ok(result) => Ok(result),
            Err(error) => {
                if error.disconnected {
                    self.pool.evict(target.device_id);
                }
                Ok(ToolResult::error(error.message))
            }
        }
    }
}

impl<P: ComputerPool> Tools for DaemonTools<P> {
    fn list(&self) -> Vec<Tool> {
        catalog::definitions(self.tools, self.multi_computer)
    }

    fn call<'a>(&'a self, call: ToolCall, progress: Option<&'a Progress<'a>>) -> Calling<'a> {
        Box::pin(self.execute(call, progress))
    }
}

async fn run_on(
    target: &Target,
    invocation: Invocation,
    progress: Option<&Progress<'_>>,
) -> Result<ToolResult, RpcCallError> {
    match invocation {
        Invocation::ListComputers | Invocation::UseWorkspace { .. } => {
            Ok(ToolResult::error("unexpected workspace dispatch"))
        }
        Invocation::ListProjects => workspace::list_projects(target).await,
        Invocation::SearchFiles { query, path, limit } => {
            files::search(target, &query, path.as_deref(), limit).await
        }
        Invocation::SystemInfo => Ok(format_system_info(target)),
        Invocation::Shell {
            command,
            cwd,
            timeout_secs,
        } => shell::run(target, &command, cwd.as_deref(), timeout_secs, progress).await,
        Invocation::ReadFile {
            path,
            offset,
            limit,
        } => files::read(target, &path, offset, limit).await,
        Invocation::WriteFile { path, content } => files::write(target, &path, &content).await,
        Invocation::EditFile {
            path,
            old_text,
            new_text,
            replace_all,
        } => files::edit(target, &path, &old_text, &new_text, replace_all).await,
        Invocation::ListDirectory { path } => files::list(target, path.as_deref()).await,
        Invocation::TerminalOpen {
            cwd,
            command,
            cols,
            rows,
        } => terminals::open(target, cwd.as_deref(), command.as_deref(), cols, rows).await,
        Invocation::TerminalInput {
            terminal_id,
            text,
            key,
            ctrl,
        } => terminals::input(target, &terminal_id, text.as_deref(), key.as_deref(), ctrl).await,
        Invocation::TerminalWait {
            terminal_id,
            kind,
            timeout_secs,
        } => terminals::wait(target, &terminal_id, kind, timeout_secs).await,
        Invocation::TerminalRead {
            terminal_id,
            history,
            lines,
        } => terminals::read(target, &terminal_id, history, lines).await,
        Invocation::TerminalSnapshot { terminal_id } => {
            terminals::snapshot(target, &terminal_id).await
        }
        Invocation::TerminalList => terminals::list(target).await,
        Invocation::TerminalClose { terminal_id } => terminals::close(target, &terminal_id).await,
    }
}

fn format_system_info(target: &Target) -> ToolResult {
    let info = &target.info;
    let mut out = String::new();
    let _infallible = writeln!(out, "name: {}", info.name.as_str());
    let _infallible = writeln!(out, "hostname: {}", info.hostname);
    match &info.os_name {
        Some(pretty) => {
            let _infallible = writeln!(out, "os: {} ({pretty})", info.os);
        }
        None => {
            let _infallible = writeln!(out, "os: {}", info.os);
        }
    }
    let _infallible = writeln!(out, "kernel: {}", info.kernel);
    let _infallible = writeln!(out, "arch: {}", info.arch);
    let _infallible = writeln!(out, "cpus: {}", u64::from(info.cpus));
    let mib = u64::from(info.memory) / (1024 * 1024);
    let _infallible = writeln!(out, "memory_mib: {mib}");
    if let Some(home) = &info.home {
        let _infallible = writeln!(out, "home: {home}");
    }
    if let Some(cwd) = &target.cwd {
        let _infallible = writeln!(out, "active_cwd: {cwd}");
    }
    let _infallible = write!(out, "localixd: {}", info.daemon.version);
    ToolResult::text(out).with_structured(serde_json::json!({
        "name": info.name.as_str(),
        "hostname": info.hostname,
        "os": info.os,
        "os_name": info.os_name,
        "kernel": info.kernel,
        "arch": info.arch,
        "cpus": u64::from(info.cpus),
        "memory_mib": mib,
        "home": info.home,
        "active_cwd": target.cwd,
        "localixd": info.daemon.version,
    }))
}
