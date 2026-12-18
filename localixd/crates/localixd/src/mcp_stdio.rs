//! `localixd mcp`: Model Context Protocol server over stdio backed by `localixd serve` (this
//! computer and every other computer of the signed-in account, end-to-end encrypted through the
//! Localix relay).

mod pool;
mod stdio_loop;

use std::collections::BTreeMap;
use std::io::Write as _;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;

use localixd_mcp::{Resources, ServerInfo, ToolSet, Tools, catalog, ui_extension};
use localixd_mcp_runner::DaemonTools;
use localixd_os::{Native, Places as _};
use localixd_transport::{CLIENT_MESSAGE_BYTES, Lines};

use crate::log::Logger;
use pool::{InitialWorkspace, PoolHandle};

/// Command-line flags for `localixd mcp`.
#[derive(Debug, Default, Clone)]
pub struct McpFlags {
    /// Pin a default remote machine (name or 32-hex device id) when `computer` is omitted.
    pub machine: Option<String>,
    /// Start in a named project from `list_projects` (resolved lazily on first call).
    pub project: Option<String>,
    /// Start in a directory path (relative to `--project` when set, else home/absolute).
    pub cwd: Option<String>,
    /// Serve only this computer (omit `list_computers` and the `computer` parameter).
    pub local_only: bool,
    /// Tool set name (`core` or `full`).
    pub tools: Option<String>,
}

/// Configuration for running an MCP stdio session against a `localixd` home folder.
#[derive(Debug, Clone)]
pub struct McpConfig {
    /// Daemon home directory (`~/.localixd` or `$LOCALIXD_HOME`).
    pub home: PathBuf,
    /// Optional default target computer name or device id.
    pub default_machine: Option<String>,
    /// Optional startup project name or path.
    pub default_project: Option<String>,
    /// Optional startup working directory path.
    pub default_cwd: Option<String>,
    /// Whether to expose only this computer.
    pub local_only: bool,
    /// Active tool set.
    pub tools: ToolSet,
}

/// Runs `localixd mcp` on standard input and output.
pub fn run(flags: McpFlags) -> ExitCode {
    let config = match parse_flags(flags) {
        Ok(config) => config,
        Err(said) => {
            drop(writeln!(std::io::stderr(), "localixd: {said}"));
            return ExitCode::from(2);
        }
    };
    let env: BTreeMap<String, String> = Native::environment();
    let home = match crate::boot::home(&env) {
        Ok(home) => home,
        Err(error) => {
            drop(writeln!(std::io::stderr(), "localixd: {error}"));
            return ExitCode::from(1);
        }
    };
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .map_err(|error| error.to_string());
    let outcome = runtime.and_then(|runtime| {
        let log = Logger::from_settings(&env);
        let full = McpConfig { home, ..config };
        let outcome = runtime.block_on(async move {
            let stdio = localixd_transport::stdio(CLIENT_MESSAGE_BYTES);
            serve(full, env, log, stdio).await
        });
        runtime.shutdown_background();
        outcome
    });
    match outcome {
        Ok(()) => ExitCode::SUCCESS,
        Err(said) => {
            drop(writeln!(std::io::stderr(), "localixd: {said}"));
            ExitCode::from(1)
        }
    }
}

/// Serves MCP JSON-RPC messages on `lines` against `config.home`'s `localixd serve`.
///
/// # Errors
/// Returns an error if reading or writing `lines` fails.
pub async fn serve(
    config: McpConfig,
    env: BTreeMap<String, String>,
    log: Logger,
    lines: Lines,
) -> Result<(), String> {
    let multi = !config.local_only;
    let extensions = match config.tools {
        ToolSet::Core => Vec::new(),
        ToolSet::Full => vec![ui_extension()],
    };
    let info = ServerInfo {
        name: "localixd",
        title: "Localix Computers",
        version: env!("CARGO_PKG_VERSION"),
        instructions: catalog::instructions(config.tools, multi),
        has_resources: true,
        extensions,
    };
    let initial = InitialWorkspace {
        machine: config.default_machine,
        project: config.default_project,
        cwd: config.default_cwd,
    };
    let pool = PoolHandle::start(config.home, initial, env, log);
    let provider = Arc::new(DaemonTools::new(pool, config.tools, multi));
    let tools: Arc<dyn Tools> = Arc::clone(&provider) as Arc<dyn Tools>;
    let resources: Arc<dyn Resources> = provider as Arc<dyn Resources>;
    stdio_loop::run(info, tools, resources, lines)
        .await
        .map_err(|error| error.to_string())
}

fn parse_flags(flags: McpFlags) -> Result<McpConfig, String> {
    if flags.local_only && flags.machine.is_some() {
        return Err("`--local-only` cannot be combined with `--machine`".to_owned());
    }
    let tools = match flags.tools.as_deref().unwrap_or("core") {
        "core" => ToolSet::Core,
        "full" => ToolSet::Full,
        other => {
            return Err(format!(
                "`--tools` must be `core` or `full` (got `{other}`)"
            ));
        }
    };
    Ok(McpConfig {
        home: PathBuf::new(),
        default_machine: flags.machine,
        default_project: flags.project,
        default_cwd: flags.cwd,
        local_only: flags.local_only,
        tools,
    })
}
