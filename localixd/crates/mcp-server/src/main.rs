//! Binary entry point for `code-mcp`: reads `--config <file.toml>`, takes the server's key from
//! `MCP_SERVER_KEY`, binds the configured socket address, and serves until `SIGINT`/`SIGTERM`. The
//! relay lets a named server alone open streams for the people it acts for, so its device id,
//! printed at the start, must be the same at each: a public server is not started without the key.

use std::io::Write as _;
use std::process::ExitCode;

use localixd_mcp_server::config::Config;
use localixd_mcp_server::{serve, server_keys};
use tokio::net::TcpListener;

fn parse_config_path() -> Result<String, String> {
    let mut args = std::env::args().skip(1);
    let mut path = None;
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--config" => {
                path = Some(
                    args.next()
                        .ok_or_else(|| "`--config` requires a file path".to_owned())?,
                );
            }
            "-h" | "--help" => {
                return Err("usage: code-mcp --config <file.toml>".to_owned());
            }
            other => {
                return Err(format!(
                    "unknown argument `{other}` (usage: code-mcp --config <file.toml>)"
                ));
            }
        }
    }
    path.ok_or_else(|| "missing `--config <file.toml>`".to_owned())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err((code, why)) => {
            drop(writeln!(std::io::stderr(), "code-mcp: {why}"));
            ExitCode::from(code)
        }
    }
}

/// Serves until asked to end; or the exit code and why not: 2 for what it was given (its
/// arguments, its configuration, its key), 1 for the rest.
fn run() -> Result<(), (u8, String)> {
    let path = parse_config_path().map_err(|why| (2, why))?;
    let text =
        std::fs::read_to_string(&path).map_err(|error| (1, format!("reading {path}: {error}")))?;
    let config = Config::parse_toml(&text).map_err(|why| (2, why))?;
    let seed = std::env::var("MCP_SERVER_KEY").ok();
    let (device, noise) = server_keys(&config, seed.as_deref()).map_err(|why| (2, why))?;
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .map_err(|error| (1, format!("runtime: {error}")))?;
    let bind = config.bind;
    let resource = config.resource.clone();
    let served = runtime.block_on(async move {
        let listener = TcpListener::bind(bind)
            .await
            .map_err(|error| format!("bind {bind}: {error}"))?;
        drop(writeln!(
            std::io::stderr(),
            "code-mcp: listening on {bind} for {resource} (device {})",
            device.id()
        ));
        serve(config, device, noise, listener, async {
            let _ = localixd_process::asked_to_end().await;
        })
        .await
    });
    served.map_err(|why| (1, why))
}
