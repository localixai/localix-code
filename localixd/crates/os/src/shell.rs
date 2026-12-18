//! The port of the person's shell: which one a terminal of the `shell` source runs, how it is made
//! to say what the daemon tells clients of a shell (its prompt, a command's start and end, its
//! folder) with nothing of the person's touched, how a command line is run as the plain shell
//! runs one, the locale a terminal's program gets when none is named, how the login shell is
//! asked for its `PATH`,
//! and the width of the console the daemon's own help is printed to. Only data and one read of
//! the console: the composition root writes the file and runs the shell through the adapters.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// Sentinel written before the login shell's environment output, framing it away from any shell
/// startup banner (`Shell::login_env`, R6).
pub const LOGIN_ENV_START: &str = "__LOCALIXD_ENV_START__";

/// Sentinel written after the login shell's environment output (`Shell::login_env`, R6).
pub const LOGIN_ENV_END: &str = "__LOCALIXD_ENV_END__";

/// How a shell is made to say its marks: a file of the daemon's own it reads first, and what its
/// start gains once that file is there.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Marked {
    /// The file the shell reads first, in the daemon's folder.
    pub file: PathBuf,
    /// What the file holds.
    pub contents: &'static str,
    /// The shell's argv once the file is there; none, it starts as it would.
    pub argv: Option<Vec<String>>,
    /// The variables its environment gains once the file is there.
    pub env: Vec<(String, String)>,
    /// Variables of the environment it starts with that are handed along under another name
    /// (the name, then the one it is handed as), for the file to put back what `env` replaced.
    pub kept: Vec<(String, String)>,
}

/// The person's shell, on this system.
pub trait Shell {
    /// `env` names the shell a new account gets, when it names none this system would run.
    fn name_default(env: &mut BTreeMap<String, String>);

    /// The person's shell: the one `env` names when this system would run it, else the
    /// system's own plainest.
    fn program(env: &BTreeMap<String, String>) -> String;

    /// The argv of `program` started as a login shell, for a person at a terminal.
    fn login(program: &str) -> Vec<String>;

    /// The argv before a command line that runs it as the system's plain shell runs one (a
    /// terminal of the `shell` source given a command), `env` being what it starts with.
    fn command(env: &BTreeMap<String, String>) -> Vec<String>;

    /// The locale a terminal's program is given when its environment names none (`LANG`); none
    /// where the system's session sets one and a name made up here may not be installed.
    fn locale() -> Option<&'static str>;

    /// How `program` is made to say its marks, its file kept under `folder` (`shell` in the
    /// daemon's folder); none, it starts as it is and is read if it says them itself.
    fn marks(program: &str, folder: &Path) -> Option<Marked>;

    /// The arguments after `program` that make the person's login shell print its environment
    /// between [`LOGIN_ENV_START`] and [`LOGIN_ENV_END`] and end; none where the system has no
    /// login shell (Windows: a program started by the system already has the person's `PATH` and
    /// environment). Shells that put user `PATH` additions in interactive startup files (zsh,
    /// bash, fish) are invoked interactively so version managers and user tool directories load.
    fn login_env(program: &str) -> Option<&'static [&'static str]>;

    /// Non-interactive login-shell fallback arguments for [`Self::login_env`], used when the
    /// interactive invocation fails or times out; none where the system has no login shell.
    fn login_env_plain() -> Option<&'static [&'static str]>;

    /// The folders a `PATH` holds when the system gave it and no shell of the person's added to
    /// it.
    fn system_path() -> &'static [&'static str];

    /// The console's width in columns, of the error stream when `error`, else the output; none
    /// when it is not a console.
    fn console_columns(error: bool) -> Option<u16>;
}
