//! The commands that run the daemon: `serve` on the Unix socket, `acp --embedded` on this process's
//! stdio, and `acp`, which carries its stdio to the folder's `serve` line for frame, starting one
//! when none runs (`crate::autostart`), and serves in this process when none can be reached. Each
//! assembles the core and its adapters and runs the shell until the core says exit. A `serve` that
//! finds its folder held says so and exits 0 (one `serve` a folder, S4); one that holds it
//! follows its own program and retires when it is replaced (`crate::watch::BinaryFollow`), and
//! runs it again in place when a client asks it to restart (`crate::restart`).

mod keep;

use std::collections::BTreeMap;
use std::path::Path;
use std::process::ExitCode;

use localixd_config::daemon::{DaemonSettings, ListenFlags, ListenPlan, Unprotected};
use localixd_core::{Boot, Input, Level, Log};
use localixd_transport::{CLIENT_MESSAGE_BYTES, Holder, Lines, Socket, TransportError};
use tokio::sync::mpsc;

use crate::access::AccessFile;
use crate::adapters::{Accepted, Adapters, Mailbox};
use crate::assembly;
use crate::boot::{self, BootError};
use crate::cli::{failed, on_two_workers};
use crate::git::GitShell;
use crate::itself::Itself;
use crate::listen::{ListenSetup, Listening};
use crate::log::Logger;
use crate::restart::Ending;
use crate::shell::{self, MAILBOX, Mail};
use crate::store::{Queues, StoreLink, chosen};

/// Why a run of the daemon ended in failure.
#[derive(Debug, thiserror::Error)]
enum RunError {
    #[error(transparent)]
    Boot(#[from] BootError),
    #[error(transparent)]
    Transport(#[from] TransportError),
    #[error(transparent)]
    Unprotected(#[from] Unprotected),
    #[error("the bridge to `localixd serve`: {0}")]
    Bridge(#[source] std::io::Error),
    #[error("no localixd serve could be reached or started for the browser")]
    NotReached,
    #[error("the runtime: {0}")]
    Runtime(#[source] std::io::Error),
    #[error("{0}")]
    Link(String),
}

/// The ways the daemon runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// `serve`: on the Unix socket until SIGTERM or SIGINT.
    Serve,
    /// `acp --embedded`: on stdio until its input closes.
    Embedded,
    /// `acp`: through a running `serve`, else as `Embedded`.
    Acp,
    /// A browser's native messaging host (`crate::browsers`): through a running `serve`, started
    /// when none runs; never on its own, as the sessions a browser shows are the machine's.
    Native,
}

/// Runs the daemon in `mode`, `serve` listening as `flags` and `daemon.toml` say; its exit code.
pub fn run(mode: Mode, flags: &ListenFlags) -> ExitCode {
    let env: BTreeMap<String, String> = <localixd_os::Native as localixd_os::Places>::environment();
    let outcome = on_two_workers(daemon(mode, &env, flags)).map_err(RunError::Runtime);
    match outcome.flatten() {
        Ok(Ending::Done) => ExitCode::SUCCESS,
        Ok(Ending::Again(program)) => crate::restart::again(&program),
        Err(error) => failed(&error),
    }
}

/// The daemon's log; only `serve` keeps `access.log`.
fn logger(mode: Mode, env: &BTreeMap<String, String>, home: &Path) -> Logger {
    let log = Logger::from_settings(env);
    match mode {
        Mode::Serve => log.with_access_log(home),
        Mode::Embedded | Mode::Acp | Mode::Native => log,
    }
}

async fn daemon(
    mode: Mode,
    env: &BTreeMap<String, String>,
    flags: &ListenFlags,
) -> Result<Ending, RunError> {
    let home = boot::home(env)?;
    let socket = crate::autostart::socket(&home);
    let log = logger(mode, env, &home);
    match mode {
        Mode::Acp => {
            let url = crate::autostart::LOCAL_URL;
            if let Some(daemon) = crate::autostart::reach(&home, &socket, url, env, log).await {
                let reach = crate::bridge::opening::Reach {
                    home: &home,
                    socket: &socket,
                    url,
                    env,
                    log,
                };
                return bridge(daemon, reach).await.map(|()| Ending::Done);
            }
        }
        Mode::Native => {
            let chats = AccessFile::read(&home, env)?.browser_chats();
            let chats = crate::browsers::chats_folder(&chats).map_err(RunError::Bridge)?;
            let url = crate::browsers::BROWSER_URL;
            let Some(daemon) = crate::autostart::reach(&home, &socket, url, env, log).await else {
                return Err(RunError::NotReached);
            };
            let browser =
                (crate::browsers::greeted(env, &chats).await).map_err(RunError::Bridge)?;
            let opened = crate::bridge::opening::Opened::default();
            return (crate::bridge::carry(browser, daemon, opened).await)
                .map(|()| Ending::Done)
                .map_err(RunError::Bridge);
        }
        Mode::Embedded => {}
        // Before anything is read or probed: a `serve` started while one runs says which, at once.
        Mode::Serve => {
            if let Some(Holder { pid }) = Socket::holder(&socket).await? {
                crate::autostart::say_running(&socket, pid);
                return Ok(Ending::Done);
            }
        }
    }
    say_not_text(log);
    let mut env = env.clone();
    let detached = env.remove(crate::autostart::DETACHED).is_some() && mode == Mode::Serve;
    crate::login_path::prepare(&mut env, detached, log).await;
    // Last: the Node.js and the adapters the daemon installs itself (`warm`).
    crate::node::widen(&mut env, &home);
    Box::pin(serve(
        &home,
        &env,
        log,
        (mode == Mode::Serve).then_some(flags),
    ))
    .await
}

/// Names in the log the variables of this process's environment that are not text, which the daemon
/// and the agents it starts read only in part (`Places::environment`); their values are not said.
fn say_not_text(log: Logger) {
    let names: Vec<String> = std::env::vars_os()
        .filter(|(name, value)| name.to_str().is_none() || value.to_str().is_none())
        .map(|(name, _)| name.to_string_lossy().into_owned())
        .collect();
    if !names.is_empty() {
        let said = Log::new(Level::Warn, "environment.not_text").with("names", names.join(", "));
        log.write(&said);
    }
}

/// Claims the socket for `serve` (S4); none when another `serve` won it since, said on stdout.
async fn claim(socket: &Path) -> Result<Option<Socket>, RunError> {
    match Socket::claim(socket).await {
        Ok(claimed) => Ok(Some(claimed)),
        Err(TransportError::Running { path, pid }) => {
            crate::autostart::say_running(&path, pid);
            Ok(None)
        }
        Err(error) => Err(error.into()),
    }
}

/// Serves in this process: on the folder's socket for `serve` (given its `flags`), else on stdio.
#[expect(
    clippy::cognitive_complexity,
    reason = "over the limit when the lint came (2026-12-23); split when it next changes"
)]
async fn serve(
    home: &Path,
    env: &BTreeMap<String, String>,
    log: Logger,
    serving: Option<&ListenFlags>,
) -> Result<Ending, RunError> {
    let home = home.to_owned();
    // Every line from here on may be followed (`_ai.localix/daemon/logs/follow`).
    let (log, lines) = log.followable();
    // Read with access, in every mode that serves: made when missing.
    let owner = crate::listen::owner_token(&home, log).map_err(RunError::Link)?;
    let (settings, plan) = decided(&home, log, serving)?;
    let mut probes = crate::probes::Probes::default();
    let started = boot::boot(&home, env, &mut probes).await?;
    crate::devices::migrate_at_start(&home, log);
    let access = AccessFile::read(&home, env)?;
    let store = crate::store::open(&home.join("daemon.db"), log).map_err(BootError::from)?;
    let let_in = crate::devices::let_in(&home, env, log);
    let queues = Queues::of(plan.is_some());
    let kept = chosen(&store, queues, let_in, log);
    let kept = (kept, assembly::terminal_limits(&settings));
    let started = Boot {
        harness_idle_ms: assembly::harness_idle_ms(&settings),
        access: access.settings(&home),
        facts: assembly::remembered(&store, &started.harnesses, log),
        listed: assembly::listed(&store, log),
        leftover: assembly::leftover(&store, log),
        learn_in: boot::learn_in(&settings, env, &home),
        ..started
    };
    // The socket before the link: a second `serve` of this folder stops before it dials one.
    let claimed = if plan.is_some() {
        let Some(claimed) = claim(&crate::autostart::socket(&home)).await? else {
            return Ok(Ending::Done);
        };
        Some(claimed)
    } else {
        None
    };
    let (send, mailbox) = mpsc::channel(MAILBOX);
    let mut adapters = Adapters::new(send.clone(), StoreLink::start(store, queues), log);
    let held = if claimed.is_some() {
        let given = (started.seed, &settings);
        Some(keep::keep(&mut adapters, (&home, env, log), &send, given).await?)
    } else {
        None
    };
    let (link, machines) = keep::follow(&mut adapters, (&home, env, log), held).await;
    adapters.serve_git(GitShell::new(&home, env), boot::person_home());
    serve_harnesses(&mut adapters, (&home, env, log), probes, &send).await;
    // What an earlier daemon of this folder left is stopped; this one's groups are kept (S3).
    adapters.keep_groups(crate::groups::Keeper::start(&home, log));
    let listening = if let (Some(claimed), Some(plan)) = (claimed, plan) {
        let setup = ListenSetup {
            home: home.clone(),
            env: env.clone(),
            log,
            mailbox: send.clone(),
            allowed: plan.origins.iter().map(ToString::to_string).collect(),
            owner,
            machines,
            link: link.clone(),
        };
        Some(listen(claimed, &plan, &setup, &adapters).await?)
    } else {
        drop(send.send(Mail::Open(stdio(&access))).await);
        None
    };
    let itself = Itself::of(&home, env, log, listening.as_ref());
    let (program, serves) = (itself.program.clone(), listening.is_some());
    let started = (started, crate::restart::plan(serves, program.as_ref()));
    adapters.serve_itself(itself);
    let following = tokio::spawn(lines.forward(send.clone()));
    let signals = tokio::spawn(shut_down_on_signal(send));
    let core = assembly::core(started, kept, (env, &home, log), &mut adapters).await;
    let core = shell::run(core, mailbox, &mut adapters).await;
    if let Some(listening) = listening {
        // Stopping the accept tasks drops the socket, which removes its file: before the clients
        // are closed, so an `acp` started again at their close finds no daemon that has ended
        // and starts the next one.
        listening.stop().await;
    }
    adapters.flush().await;
    signals.abort();
    following.abort();
    if let Some(link) = link {
        link.stop().await;
    }
    log.flush();
    let stays = crate::autostart::kept() || crate::remote::is_on(&home).await;
    Ok(crate::restart::ending(&core, stays, program))
}

/// The one client of a daemon on stdio: its own process's input and output, the local device.
fn stdio(access: &AccessFile) -> Accepted {
    Accepted {
        lines: localixd_transport::stdio(CLIENT_MESSAGE_BYTES),
        grant: access.local(),
        ends_daemon: true,
        revoke: None,
        regranted: None,
        listener: false,
    }
}

/// The harnesses checked with `probes` (what boot printed) from now on, and the core told the
/// daemon started: its first check makes the harnesses ready (`warm`) off the start's path, so a
/// first chat waits on nothing and is told as each step moves and when the harnesses change.
async fn serve_harnesses(
    adapters: &mut Adapters,
    (home, env, log): (&Path, &BTreeMap<String, String>, Logger),
    probes: crate::probes::Probes,
    mailbox: &Mailbox,
) {
    let catalog = crate::catalog::Catalog::new(home.to_owned(), env.clone(), log, probes);
    adapters.serve_harnesses(catalog);
    let path = crate::catalog::path_folders(env);
    drop(mailbox.send(Mail::Input(Input::Started { path })).await);
}

/// `daemon.toml`, and for `serve` where it listens, its `flags` over the file: decided before
/// anything starts, so protected mode refuses a port other machines reach at once.
fn decided(
    home: &Path,
    log: Logger,
    serving: Option<&ListenFlags>,
) -> Result<(DaemonSettings, Option<ListenPlan>), RunError> {
    let Some(flags) = serving else {
        return Ok((assembly::stdio_settings(home, log), None));
    };
    let settings = boot::daemon_settings(home)?;
    let plan = settings.listen.decide(flags)?;
    Ok((settings, Some(plan)))
}

/// `serve`'s listeners started as `plan` says, its program followed, and the start said.
async fn listen(
    claimed: Socket,
    plan: &ListenPlan,
    setup: &ListenSetup,
    adapters: &Adapters,
) -> Result<Listening, RunError> {
    let socket = claimed.path().to_owned();
    let listening = crate::listen::bind(claimed, plan, setup).await?;
    follow_program(adapters, &setup.env, setup.log).await;
    crate::autostart::say_serving(&socket);
    Ok(listening)
}

/// `serve` follows the file it runs from: replaced, it retires (`Input::Retire`).
async fn follow_program(adapters: &Adapters, env: &BTreeMap<String, String>, log: Logger) {
    if let Some(follow) = crate::watch::BinaryFollow::of(env) {
        let said = Log::new(Level::Info, "program.following").with("file", follow.file().display());
        log.write(&said);
        adapters.follow_binary(follow).await;
    } else {
        log.write(&Log::new(Level::Warn, "program.unfollowed"));
    }
}

/// A stop from outside (SIGTERM or SIGINT on Unix, `localixd_process::asked_to_end`, R6) ends
/// the daemon as its input closing would.
async fn shut_down_on_signal(mailbox: Mailbox) {
    if localixd_process::asked_to_end().await {
        drop(mailbox.send(Mail::Input(Input::Shutdown)).await);
    }
}

/// Carries this process's stdio to the `serve` reached (`crate::bridge`), one older than this
/// build replaced at the first exchange (`crate::bridge::opening`).
async fn bridge(daemon: Lines, reach: crate::bridge::opening::Reach<'_>) -> Result<(), RunError> {
    let (to_stdout, mut from_stdin) = localixd_transport::stdio(CLIENT_MESSAGE_BYTES);
    from_stdin = Box::pin(futures::StreamExt::fuse(from_stdin));
    let (daemon, opened) = crate::bridge::opening::open(&mut from_stdin, daemon, reach)
        .await
        .map_err(RunError::Bridge)?;
    crate::bridge::carry((to_stdout, from_stdin), daemon, opened)
        .await
        .map_err(RunError::Bridge)
}
