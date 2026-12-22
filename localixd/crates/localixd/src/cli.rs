//! The command line: its commands, options, help, errors and exit codes, held by `tests/cli.rs` to
//! recorded traces (V3). A usage error is said on stderr with exit 2, help and the version on
//! stdout with 0. The line is read as commander reads it ([`parse`], over the commands as data in
//! [`spec`]); what each command prints is its own module's.

mod given;
pub(crate) mod help;
mod parse;
mod spec;
mod suggest;

use std::ffi::OsString;
use std::io::Write as _;
use std::process::ExitCode;

use localixd_config::daemon::ListenFlags;

use crate::added::Added;
use crate::devices_command::DevicesCommand;
use crate::link_command::LinkCommand;
use parse::Outcome;

/// A command line as a command to run.
#[derive(Debug)]
pub enum Command {
    /// `serve [--listen] [--allow] [--origin] [--insecure] [--detach]`.
    Serve(ServeFlags),
    /// `acp [--embedded] [--machine <device>]`.
    Acp {
        /// Serve in this process even when `localixd serve` runs.
        embedded: bool,
        /// Another machine of the account, reached through `localixd serve`.
        machine: Option<String>,
    },
    /// `mcp [--machine <machine>] [--project <project>] [--cwd <path>] [--local-only] [--tools <core|full>]`.
    Mcp(crate::mcp_stdio::McpFlags),
    /// `stop`.
    Stop,
    /// `browsers [--remove]`.
    Browsers {
        /// Take the host files away.
        remove: bool,
    },
    /// `harnesses [--json]`.
    Harnesses {
        /// As JSON.
        json: bool,
    },
    /// The `harness` group.
    Harness(Harness),
    /// `link --status`, `identity`.
    Link(LinkCommand),
    /// The `devices` group.
    Devices(DevicesCommand),
    /// `login`, `logout`, `account`, `machines`.
    Account(crate::account_command::AccountCommand),
    /// `licenses`.
    Licenses,
}

/// `serve`'s flags as the command line gave them, each over its key in `daemon.toml`'s
/// `[listen]`; read into the settings' types before the daemon starts (`spec::serve`).
#[derive(Debug, Default)]
pub struct ServeFlags {
    /// `--listen <host:port>`.
    pub listen: Option<String>,
    /// `--allow <list>`, its items.
    pub allow: Option<Vec<String>>,
    /// `--origin <list>`, its items.
    pub origin: Option<Vec<String>>,
    /// `--insecure`.
    pub insecure: bool,
    /// `--detach`: started in the background, the command returning once it answers.
    pub detach: bool,
}

impl ServeFlags {
    /// The command line of the `serve` these flags start, `--detach` left out: what a detached
    /// start runs (`crate::autostart::detach`).
    #[must_use]
    pub fn serve_args(&self) -> Vec<String> {
        let mut args = vec!["serve".to_owned()];
        let mut valued = |name: &str, value: Option<String>| {
            if let Some(value) = value {
                args.extend([name.to_owned(), value]);
            }
        };
        valued("--listen", self.listen.clone());
        valued("--allow", self.allow.as_ref().map(|items| items.join(",")));
        valued(
            "--origin",
            self.origin.as_ref().map(|items| items.join(",")),
        );
        if self.insecure {
            args.push("--insecure".to_owned());
        }
        args
    }
}

/// The `harness` group: `check` (`check.rs`), `available`, `add`, `remove` (`added.rs`).
#[derive(Debug)]
pub enum Harness {
    /// Start one, make a session, close it; say how it went.
    Check {
        /// An agent id, as `localixd harnesses` lists it.
        id: String,
    },
    /// Those of the agents added.
    Added(Added),
}

/// The version `-v` prints: this crate's version.
const VERSION: &str = env!("CARGO_PKG_VERSION");

/// Writes `text` whole to stdout or stderr; nothing more can be said when it is gone, and the
/// exit code still says how the run ended.
pub(crate) fn write(error: bool, text: &str) {
    let written = if error {
        std::io::stderr().write_all(text.as_bytes())
    } else {
        std::io::stdout().write_all(text.as_bytes())
    };
    drop(written);
}

/// Says why a command failed (`localixd: <why>`), with exit 1.
pub(crate) fn failed(error: &dyn std::fmt::Display) -> ExitCode {
    write(true, &format!("localixd: {error}\n"));
    ExitCode::from(1)
}

/// Runs `work`, a command that carries this process's stdio, on a runtime of two workers; what is
/// left then (a task still reading a closed stdin, a socket nobody uses) is not waited for.
pub(crate) fn on_two_workers<T>(work: impl Future<Output = T>) -> std::io::Result<T> {
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()?;
    let done = runtime.block_on(work);
    runtime.shutdown_background();
    Ok(done)
}

/// Runs the command line `args` names (the program's name first) and gives its exit code.
pub fn run(args: impl IntoIterator<Item = impl Into<OsString>>) -> ExitCode {
    let mut args: Vec<OsString> = args.into_iter().skip(1).map(Into::into).collect();
    // The hidden command a terminal's program starts as (`localixd_process::pty`): its argv is
    // passed on as given, never read as text, and it is in no help.
    if args
        .first()
        .is_some_and(|first| first == localixd_process::pty::EXEC_COMMAND)
    {
        let failed = localixd_process::pty::exec(args.split_off(1));
        write(true, &format!("localixd: {failed}\n"));
        return ExitCode::from(127);
    }
    // A browser starts its native messaging host with the extension's origin as the first
    // argument (`crate::browsers`): never typed by a person, so in no help.
    if args.first().is_some_and(|first| {
        first
            .to_string_lossy()
            .starts_with(crate::browsers::ORIGIN_PREFIX)
    }) {
        return crate::serve::run(crate::serve::Mode::Native, &ListenFlags::default());
    }
    let args: Vec<String> = args
        .into_iter()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect();
    match parse::parse(&spec::ROOT, args) {
        Outcome::Run(command) => dispatch(*command),
        Outcome::Version => {
            write(false, &format!("{VERSION}\n"));
            ExitCode::SUCCESS
        }
        Outcome::Usage(said) => {
            write(true, &format!("{said}\n"));
            ExitCode::from(2)
        }
        Outcome::Help { path, error } => {
            let mut text = help::format(&path, help::width(error));
            // The root's footer, after its help only (commander's `afterHelp` on the root).
            if path.len() == 1 {
                text.push_str(spec::FOOTER);
                text.push('\n');
            }
            write(error, &text);
            // Help asked for is an answer; a group named without a command is a usage error.
            if error {
                ExitCode::from(2)
            } else {
                ExitCode::SUCCESS
            }
        }
    }
}

fn dispatch(command: Command) -> ExitCode {
    match command {
        Command::Serve(flags) => {
            let (detach, args) = (flags.detach, flags.serve_args());
            match spec::serve::read(flags) {
                // Read first, so a value that does not read is said here, not in the log.
                Ok(_) if detach => crate::autostart::detach(&args),
                Ok(flags) => crate::serve::run(crate::serve::Mode::Serve, &flags),
                // commander's exit for an option argument its parser refused.
                Err(said) => {
                    write(true, &format!("{said}\n"));
                    ExitCode::from(1)
                }
            }
        }
        Command::Acp {
            machine: Some(device),
            ..
        } => crate::acp_machine::run(&device),
        Command::Acp { embedded, .. } => {
            let mode = if embedded {
                crate::serve::Mode::Embedded
            } else {
                crate::serve::Mode::Acp
            };
            crate::serve::run(mode, &ListenFlags::default())
        }
        Command::Mcp(flags) => crate::mcp_stdio::run(flags),
        Command::Stop => crate::stop::run(),
        Command::Browsers { remove } => crate::browsers::run(remove),
        Command::Harnesses { json } => crate::listing::run(json),
        Command::Harness(Harness::Check { id }) => crate::check::run(&id),
        Command::Harness(Harness::Added(added)) => crate::added::run(&added),
        Command::Link(link) => crate::link_command::run(link),
        Command::Devices(devices) => crate::devices_command::run(devices),
        Command::Account(account) => crate::account_command::run(account),
        Command::Licenses => {
            write(false, crate::licenses::NOTICES);
            ExitCode::SUCCESS
        }
    }
}
