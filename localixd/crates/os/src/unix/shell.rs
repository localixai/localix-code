//! [`Shell`] on Unix: the person's shell is `SHELL` when it is an absolute path, else `/bin/sh`;
//! a new account's is zsh on macOS and sh elsewhere. zsh and bash are made to say their marks
//! (OSC 133 and OSC 7) by a file of the daemon's own each reads first: zsh's `.zshenv` through
//! `ZDOTDIR`, which then hands the person's own `ZDOTDIR` back; bash's `bashrc` through
//! `--rcfile`, which reads a login bash's files. Another shell starts as it is.

use std::collections::BTreeMap;
use std::io::IsTerminal as _;
use std::path::Path;

use super::Unix;
use crate::shell::{Marked, Shell};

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

    fn marks(program: &str, folder: &Path, env: &BTreeMap<String, String>) -> Option<Marked> {
        let name = Path::new(program).file_name()?.to_str()?;
        match name {
            "zsh" => {
                let zdotdir = folder.join("zsh");
                let mut vars = Vec::with_capacity(2);
                // Its own ZDOTDIR is handed along, for the file to put back.
                if let Some(own) = env.get("ZDOTDIR") {
                    vars.push((OWN_ZDOTDIR.to_owned(), own.clone()));
                }
                vars.push(("ZDOTDIR".to_owned(), zdotdir.to_string_lossy().into_owned()));
                Some(Marked {
                    file: zdotdir.join(".zshenv"),
                    contents: ZSHENV,
                    argv: None,
                    env: vars,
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
                })
            }
            _ => None,
        }
    }

    fn print_path() -> Option<&'static [&'static str]> {
        Some(&["-lc", "printf %s \"$PATH\""])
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
