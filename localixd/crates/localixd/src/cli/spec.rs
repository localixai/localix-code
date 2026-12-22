//! The command line as data: every command, its arguments and options in the order commander lists
//! them, and the words of its help. [`super::parse`] reads a command line against it as commander
//! does, and [`super::help`] prints its help as commander does; a command run is built here into
//! [`Command`], so no command is ever matched by its name.

mod account;
mod devices;
pub(super) mod serve;

use super::given::Given;
use super::{Command, Harness};
use crate::added::Added;
use crate::link_command::LinkCommand;
use account::{ACCOUNT, LOGIN, LOGOUT, MACHINES, REMOTE};
use devices::DEVICES;
use serve::SERVE;

/// One command: a group (its `commands`, no `run`) or a command that runs.
#[derive(Debug)]
pub(crate) struct Spec {
    /// Its name on the command line.
    pub(crate) name: &'static str,
    /// What its help says it does.
    pub(crate) description: &'static str,
    /// Its arguments, in order.
    pub(crate) args: &'static [Arg],
    /// Its options, in the order the help lists them (the help option comes last, always).
    pub(crate) options: &'static [Opt],
    /// Its commands.
    pub(crate) commands: &'static [Spec],
    /// What it runs, made of what the command line gave; none for a group.
    pub(crate) run: Option<fn(Given) -> Command>,
}

/// An argument.
#[derive(Debug)]
pub(crate) struct Arg {
    /// Its name, as the help and the errors say it.
    pub(crate) name: &'static str,
    /// `<name>`, else `[name]`.
    pub(crate) required: bool,
    /// `name...`: it takes every argument left.
    pub(crate) variadic: bool,
    /// What the help says it is.
    pub(crate) description: &'static str,
}

/// What an option takes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Takes {
    /// Nothing: it is a flag.
    Nothing,
    /// A value, the next argument or after `=`.
    Value,
    /// Nothing, and it prints the version and ends the run (the root's `-v, --version`).
    Version,
}

/// An option.
#[derive(Debug)]
pub(crate) struct Opt {
    /// As the help shows it: `-v, --version`, `--profile <profile>`.
    pub(crate) flags: &'static str,
    /// `--long`.
    pub(crate) long: &'static str,
    /// `-s`, when it has one.
    pub(crate) short: Option<&'static str>,
    /// What it takes.
    pub(crate) takes: Takes,
    /// What the help says it does.
    pub(crate) description: &'static str,
}

impl Opt {
    /// Whether `arg` names it, as commander's `Option.is`.
    #[must_use]
    pub(crate) fn is(&self, arg: &str) -> bool {
        self.long == arg || self.short == Some(arg)
    }
}

const fn arg(name: &'static str, required: bool, description: &'static str) -> Arg {
    Arg {
        name,
        required,
        variadic: false,
        description,
    }
}

const fn flag(long: &'static str, description: &'static str) -> Opt {
    Opt {
        flags: long,
        long,
        short: None,
        takes: Takes::Nothing,
        description,
    }
}

const fn valued(flags: &'static str, long: &'static str, description: &'static str) -> Opt {
    Opt {
        flags,
        long,
        short: None,
        takes: Takes::Value,
        description,
    }
}

const fn leaf(
    name: &'static str,
    description: &'static str,
    args: &'static [Arg],
    options: &'static [Opt],
    run: fn(Given) -> Command,
) -> Spec {
    Spec {
        name,
        description,
        args,
        options,
        commands: &[],
        run: Some(run),
    }
}
const HARNESS: Spec = Spec {
    name: "harness",
    description: "check, add and remove agents",
    args: &[],
    options: &[],
    commands: &[
        leaf(
            "check",
            "start one, make a session, close it; say how it went",
            &[arg(
                "id",
                true,
                "an agent id, as localixd harnesses lists it",
            )],
            &[],
            |given| Command::Harness(Harness::Check { id: given.must(0) }),
        ),
        leaf(
            "available",
            "the agents the ACP registry lists, and how each would run here",
            &[],
            &[],
            |_| Command::Harness(Harness::Added(Added::Available)),
        ),
        leaf(
            "add",
            "add one of the registry agents",
            &[arg("id", true, "its id in the registry")],
            &[flag("--force", "install it again")],
            |given| {
                Command::Harness(Harness::Added(Added::Add {
                    id: given.must(0),
                    force: given.flag("--force"),
                }))
            },
        ),
        leaf(
            "remove",
            "take an added agent away, with its download",
            &[arg("id", true, "an added agent id")],
            &[],
            |given| Command::Harness(Harness::Added(Added::Remove { id: given.must(0) })),
        ),
    ],
    run: None,
};

/// The root, `localixd`.
pub(crate) const ROOT: Spec = Spec {
    name: "localixd",
    description: "One ACP agent for every coding agent on this machine.",
    args: &[],
    options: &[Opt {
        flags: "-v, --version",
        long: "--version",
        short: Some("-v"),
        takes: Takes::Version,
        description: "output the version number",
    }],
    commands: &[
        SERVE,
        leaf(
            "acp",
            "ACP on stdin and stdout (for an editor or a script): through localixd serve, started \
             in the background when none runs, else on its own",
            &[],
            &[
                flag(
                    "--embedded",
                    "always on its own, never through localixd serve",
                ),
                valued(
                    "--machine <device>",
                    "--machine",
                    "another machine of your account, a device of its trust log (localixd \
                     machines lists those online), through localixd serve",
                ),
            ],
            |given| Command::Acp {
                embedded: given.flag("--embedded"),
                machine: given.value("--machine"),
            },
        ),
        leaf(
            "mcp",
            "MCP server on stdin and stdout for this computer and the account's other computers \
             (end-to-end encrypted through localixd serve and the relay)",
            &[],
            &[
                valued(
                    "--machine <machine>",
                    "--machine",
                    "default remote computer by name or device id when `computer` is omitted",
                ),
                valued(
                    "--project <project>",
                    "--project",
                    "initial project by name or path from `list_projects`",
                ),
                valued(
                    "--cwd <path>",
                    "--cwd",
                    "initial working directory (relative to `--project` when set)",
                ),
                flag(
                    "--local-only",
                    "expose only this computer (omit `list_computers` and `computer`)",
                ),
                valued(
                    "--tools <set>",
                    "--tools",
                    "tool set to expose: `core` (default) or `full` (adds interactive terminals)",
                ),
            ],
            |given| {
                Command::Mcp(crate::mcp_stdio::McpFlags {
                    machine: given.value("--machine"),
                    project: given.value("--project"),
                    cwd: given.value("--cwd"),
                    local_only: given.flag("--local-only"),
                    tools: given.value("--tools"),
                })
            },
        ),
        leaf(
            "stop",
            "stop the localixd serve of this folder, if one runs",
            &[],
            &[],
            |_| Command::Stop,
        ),
        leaf(
            "browsers",
            "let the Chromium browsers here start localixd for Localix Code for Chrome (install.sh \
             does this)",
            &[],
            &[flag("--remove", "take that away again")],
            |given| Command::Browsers {
                remove: given.flag("--remove"),
            },
        ),
        leaf(
            "harnesses",
            "the agents it knows and whether each can run here",
            &[],
            &[flag("--json", "as JSON")],
            |given| Command::Harnesses {
                json: given.flag("--json"),
            },
        ),
        HARNESS,
        DEVICES,
        leaf(
            "link",
            "the link to the relay, up while this machine is signed in (localixd login) with \
             remote access on (localixd remote on)",
            &[],
            &[flag(
                "--status",
                "whether this machine is linked, to which relay, and its last error",
            )],
            |given| {
                Command::Link(LinkCommand::Status {
                    asked: given.flag("--status"),
                })
            },
        ),
        leaf(
            "identity",
            "this machine's key fingerprint and device id, as `localixd devices` shows them on \
             the account's other machines",
            &[],
            &[],
            |_| Command::Link(LinkCommand::Identity),
        ),
        MACHINES,
        LOGIN,
        LOGOUT,
        ACCOUNT,
        REMOTE,
        leaf(
            "licenses",
            "the licences and notices of the third-party code this executable holds",
            &[],
            &[],
            |_| Command::Licenses,
        ),
    ],
    run: None,
};

/// What the root's help says after its commands.
pub(crate) const FOOTER: &str = "
Its folder is ~/.localixd (LOCALIXD_HOME moves it); harnesses.toml there adds your own agents,
daemon.toml says where serve listens unless its flags say, access.toml what each device may do.
LOCALIXD_REGISTRY_URL reads the registry from another address (https, or a file:// of yours).

localixd is free and made by a small lab without investors. If it saves you time, you can buy us a
coffee: https://buymeacoffee.com/localix";
