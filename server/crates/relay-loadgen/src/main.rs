//! `relay-loadgen <scenario> [options]`: the relay's load rig (docs/CAPACITY.md). It starts an
//! issuer of its own, runs the built `code-server` against it on the memory store, drives it over
//! real sockets as machines, clients and pages do, and prints what it measured:
//!
//! - `links`: N machines hold their links; memory per link, time to be placed;
//! - `storm`: then every link drops and dials again at once; time until all are back;
//! - `streams`: N streams echo frames of `--size` bytes, `--window` in flight, for `--secs`;
//! - `pages`: `--concurrency` pages open sockets by tickets for `--secs`.
//!
//! `--concurrency` is also how many links dial at once in `links` and `storm` (64 by default):
//! a system's accept queue caps the server's backlog (`kern.ipc.somaxconn`, 128 on macOS), and
//! dials past it lose their SYN and wait out the retransmits.
//!
//! Options: `--n`, `--size`, `--window`, `--secs`, `--concurrency`, and `--server`, the binary
//! (`target/release/code-server` by default). Each run raises nothing itself: the shell's open
//! files limit (`ulimit -n`) must hold two sockets per link and per stream.

mod clock;
mod device;
mod fleet;
mod issuer;
mod links;
mod machine;
mod pages;
mod server;
mod socket;
mod streams;

use machine::Rig;
use socket::Failed;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;

/// What a run was asked.
struct Args {
    scenario: String,
    n: usize,
    load: streams::Load,
    concurrency: usize,
    server: PathBuf,
}

fn args(raw: &[String]) -> Result<Args, Failed> {
    let mut parsed = Args {
        scenario: raw
            .first()
            .cloned()
            .ok_or("a scenario: links, storm, streams or pages")?,
        n: 1000,
        load: streams::Load {
            size: 16 * 1024,
            window: 8,
            secs: 10,
        },
        concurrency: 64,
        server: PathBuf::from("target/release/code-server"),
    };
    let mut rest = raw.iter().skip(1);
    while let (Some(key), Some(value)) = (rest.next(), rest.next()) {
        match key.as_str() {
            "--n" => parsed.n = value.parse()?,
            "--size" => parsed.load.size = value.parse()?,
            "--window" => parsed.load.window = value.parse()?,
            "--secs" => parsed.load.secs = value.parse()?,
            "--concurrency" => parsed.concurrency = value.parse()?,
            "--server" => parsed.server = PathBuf::from(value),
            other => return Err(format!("unknown option {other}").into()),
        }
    }
    Ok(parsed)
}

async fn run(args: Args) -> Result<Vec<String>, Failed> {
    let dir = std::env::temp_dir().join(format!("relay-loadgen-{}", std::process::id()));
    tokio::fs::create_dir_all(&dir).await?;
    let lines = against(&args, &dir).await;
    tokio::fs::remove_dir_all(&dir).await?;
    lines
}

/// Starts the issuer and the server, its files in `dir`, and runs the scenario against them.
async fn against(args: &Args, dir: &std::path::Path) -> Result<Vec<String>, Failed> {
    let issuer = issuer::Issuer::start().await?;
    let server = server::Server::start(&args.server, dir, &issuer).await?;
    let rig = Arc::new(Rig {
        at: server.at,
        relay: server.relay.clone(),
        origin: server.origin.clone(),
    });
    let now = clock::unix_now();
    let machines = machine::machines(&issuer, &rig.relay, args.n, now);
    match args.scenario.as_str() {
        "links" => links::links(&rig, &server, &machines, args.concurrency).await,
        "storm" => links::storm(&rig, &machines, args.concurrency).await,
        "streams" => streams::run(&rig, &server, &machines, args.load).await,
        "pages" => {
            pages::run(
                &rig,
                &issuer,
                &machines,
                (args.concurrency, args.load.secs, now),
            )
            .await
        }
        other => Err(format!("no scenario {other}: links, storm, streams or pages").into()),
    }
}

#[expect(
    clippy::print_stdout,
    clippy::print_stderr,
    reason = "the rig's report is its output"
)]
fn main() -> ExitCode {
    let raw: Vec<String> = std::env::args().skip(1).collect();
    let outcome = args(&raw).and_then(|args| {
        tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()?
            .block_on(run(args))
    });
    match outcome {
        Ok(lines) => {
            for line in lines {
                println!("{line}");
            }
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("relay-loadgen: {e}");
            ExitCode::FAILURE
        }
    }
}
