//! Binary entry point for `code-mcp`: reads `--config <file.toml>`, initializes the server's
//! keys, binds the configured socket address, and serves until `SIGINT`/`SIGTERM`.

use std::io::Write as _;
use std::process::ExitCode;

use localixd_mcp_server::config::Config;
use localixd_mcp_server::{make_keys, serve};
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
    let path = match parse_config_path() {
        Ok(path) => path,
        Err(msg) => {
            drop(writeln!(std::io::stderr(), "code-mcp: {msg}"));
            return ExitCode::from(2);
        }
    };
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(error) => {
            drop(writeln!(
                std::io::stderr(),
                "code-mcp: reading {path}: {error}"
            ));
            return ExitCode::from(1);
        }
    };
    let config = match Config::parse_toml(&text) {
        Ok(config) => config,
        Err(error) => {
            drop(writeln!(std::io::stderr(), "code-mcp: {error}"));
            return ExitCode::from(2);
        }
    };
    let seed = std::env::var("MCP_SERVER_KEY").ok();
    let (device, noise) = match make_keys(seed.as_deref()) {
        Ok(keys) => keys,
        Err(error) => {
            drop(writeln!(std::io::stderr(), "code-mcp: {error}"));
            return ExitCode::from(2);
        }
    };
    let runtime = match tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
    {
        Ok(rt) => rt,
        Err(error) => {
            drop(writeln!(std::io::stderr(), "code-mcp: runtime: {error}"));
            return ExitCode::from(1);
        }
    };
    let bind = config.bind;
    let resource = config.resource.clone();
    let outcome = runtime.block_on(async move {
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
    match outcome {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            drop(writeln!(std::io::stderr(), "code-mcp: {error}"));
            ExitCode::from(1)
        }
    }
}
