//! [`Shell`] on Unix: the person's shell is `SHELL` when it is an absolute path, else `/bin/sh`; a
//! new account's is zsh on macOS and sh elsewhere; a command line runs as `/bin/sh -c`, and a
//! terminal's program with no locale is given `en_US.UTF-8` on macOS alone. zsh and bash are made
//! to say their marks (OSC 133 and OSC 7) by a file of the daemon's own each reads first: zsh's
//! `.zshenv` through `ZDOTDIR`, which then hands the person's own `ZDOTDIR` back; bash's `bashrc`
//! through `--rcfile`, which reads a login bash's files. Another shell starts as it is.

use std::collections::BTreeMap;
use std::io::IsTerminal as _;
use std::path::Path;

use super::Unix;
use crate::shell::{Marked, Shell};

/// Command that frames the shell's environment between [`crate::LOGIN_ENV_START`] and
/// [`crate::LOGIN_ENV_END`], using NUL-delimited `env -0` when supported and falling back to
/// line-delimited `env` otherwise.
const PRINT_ENV: &str = "printf '\\n__LOCALIXD_ENV_START__\\0'; env -0 2>/dev/null || env; printf '\\0__LOCALIXD_ENV_END__\\n'";

/// What zsh reads in place of the person's `.zshenv`.
const ZSHENV: &str = include_str!("marks/zshenv");
/// What bash reads in place of a login shell's files, which it reads itself.
const BASHRC: &str = include_str!("marks/bashrc");
/// Where the zsh file finds the person's own `ZDOTDIR` to hand back.
const OWN_ZDOTDIR: &str = "LOCALIXD_ZDOTDIR";

/// The shell a new account gets on this system.
const DEFAULT_SHELL: &str = if cfg!(target_os = "macos") {
    "/bin/zsh"
} else {
    "/bin/sh"
};

/// The shell every Unix has.
const PLAIN_SHELL: &str = "/bin/sh";

/// The folders a `PATH` holds when the system gave it.
const SYSTEM_PATH: [&str; 4] = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];

/// The shell `env` names, when it is an absolute path.
fn named(env: &BTreeMap<String, String>) -> Option<&str> {
    env.get("SHELL")
        .map(String::as_str)
        .filter(|shell| shell.starts_with('/'))
}

impl Shell for Unix {
    fn name_default(env: &mut BTreeMap<String, String>) {
        if named(env).is_none() {
            env.insert("SHELL".to_owned(), DEFAULT_SHELL.to_owned());
        }
    }

    fn program(env: &BTreeMap<String, String>) -> String {
        named(env).unwrap_or(PLAIN_SHELL).to_owned()
    }

    fn login(program: &str) -> Vec<String> {
        vec![program.to_owned(), "-l".to_owned()]
    }

    fn command(_env: &BTreeMap<String, String>) -> Vec<String> {
        vec![PLAIN_SHELL.to_owned(), "-c".to_owned()]
    }

    fn locale() -> Option<&'static str> {
        // An app started from the Finder or the Dock has no `LANG`, and a program then reads and
        // writes text as ASCII: a terminal there sets this one. Elsewhere a desktop session sets one.
        cfg!(target_os = "macos").then_some("en_US.UTF-8")
    }

    fn marks(program: &str, folder: &Path) -> Option<Marked> {
        let name = Path::new(program).file_name()?.to_str()?;
        match name {
            "zsh" => {
                let zdotdir = folder.join("zsh");
                Some(Marked {
                    file: zdotdir.join(".zshenv"),
                    contents: ZSHENV,
                    argv: None,
                    env: vec![("ZDOTDIR".to_owned(), zdotdir.to_string_lossy().into_owned())],
                    // Its own ZDOTDIR is handed along, for the file to put back.
                    kept: vec![("ZDOTDIR".to_owned(), OWN_ZDOTDIR.to_owned())],
                })
            }
            "bash" => {
                // A login bash reads no file it can be handed: this one starts as a shell that
                // does, and the file reads what a login shell would.
                let file = folder.join("bash").join("bashrc");
                let rcfile = file.to_string_lossy().into_owned();
                Some(Marked {
                    file,
                    contents: BASHRC,
                    argv: Some(vec![program.to_owned(), "--rcfile".to_owned(), rcfile]),
                    env: Vec::new(),
                    kept: Vec::new(),
                })
            }
            _ => None,
        }
    }

    fn login_env(program: &str) -> Option<&'static [&'static str]> {
        let name = Path::new(program).file_name().and_then(|s| s.to_str());
        match name {
            // `+m` disables job control (MONITOR) so an interactive shell run in its own process
            // group (`localixd-process`, S3) never stops on SIGTTIN/SIGTTOU when the daemon
            // inherited a controlling terminal.
            Some("zsh" | "bash") => Some(&["+m", "-i", "-l", "-c", PRINT_ENV]),
            Some("fish") => Some(&["-i", "-l", "-c", PRINT_ENV]),
            _ => Some(&["-l", "-c", PRINT_ENV]),
        }
    }

    fn login_env_plain() -> Option<&'static [&'static str]> {
        Some(&["-l", "-c", PRINT_ENV])
    }

    fn system_path() -> &'static [&'static str] {
        &SYSTEM_PATH
    }

    fn console_columns(error: bool) -> Option<u16> {
        let size = if error {
            let stderr = std::io::stderr();
            (stderr.is_terminal())
                .then(|| rustix::termios::tcgetwinsize(&stderr).ok())
                .flatten()
        } else {
            let stdout = std::io::stdout();
            (stdout.is_terminal())
                .then(|| rustix::termios::tcgetwinsize(&stdout).ok())
                .flatten()
        };
        size.map(|size| size.ws_col)
    }
}
