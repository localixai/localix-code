//! The shell a terminal of the `shell` source runs (`terminals.shell`): the person's shell as the
//! system names it (`localixd_os::Shell`, R6), started as a login shell with the base environment
//! alone (S3); a command line given runs as the system's plain shell runs one, with the same
//! base set; and the locale the system gives a terminal's program that names none. A shell the system knows how to mark is made to say what the daemon tells clients
//! of a shell (its prompt, a command's start and end, OSC 133; its folder, OSC 7) with nothing of
//! the person's touched: it reads a file of the daemon's own folder first (`shell/...`), written
//! there at start when it is not there as it should be (0600 in the 0700 folder, S4). Another
//! shell starts as it is, and is read if it says those itself. A file that cannot be written
//! starts the shell as it is, said in the log.

use std::collections::BTreeMap;
use std::path::Path;

use localixd_core::terminals::{Marks, Shell};
use localixd_core::{Launch, Level, Log};
use localixd_os::{Native, Places as _, PrivateFiles as _, Shell as _};

use crate::log::Logger;

/// What a `shell` terminal runs, from the daemon's environment `env`, with its file kept in the
/// daemon's folder `home`: the person's shell, marked; a command line given, run as the system's
/// plain shell runs one with the base set; and the locale every terminal is given when it names
/// none.
#[must_use]
pub fn shell(env: &BTreeMap<String, String>, home: &Path, log: Logger) -> Shell {
    let base =
        localixd_config::environment::harness_environment(env, Native::base_environment(), &[]);
    let command = Launch {
        argv: Native::command(env),
        env: base.clone(),
    };
    let (login, marks) = launch(env, base, home, log);
    Shell {
        login,
        marks,
        command,
        locale: Native::locale().map(str::to_owned),
    }
}

/// The person's shell started as a login shell with `base`, and the variables that mark it,
/// when it can be marked. What the marks hand along is read from the daemon's `env`, which the
/// base set may leave out: the core hands it along again from variables a client gives.
fn launch(
    env: &BTreeMap<String, String>,
    base: BTreeMap<String, String>,
    home: &Path,
    log: Logger,
) -> (Launch, Marks) {
    let program = Native::program(env);
    let mut launch = Launch {
        argv: Native::login(&program),
        env: base,
    };
    let Some(marked) = Native::marks(&program, &home.join("shell")) else {
        return (launch, Marks::default());
    };
    if let Err(error) = written(&marked.file, marked.contents) {
        let unmarked = Log::new(Level::Warn, "terminal.shell_unmarked")
            .with("shell", &program)
            .with("error", error.to_string());
        log.write(&unmarked);
        return (launch, Marks::default());
    }
    if let Some(argv) = marked.argv {
        launch.argv = argv;
    }
    for (name, handed) in &marked.kept {
        if let Some(value) = env.get(name) {
            launch.env.insert(handed.clone(), value.clone());
        }
    }
    let marks = Marks {
        set: marked.env,
        kept: marked.kept,
    };
    (launch, marks)
}

/// The daemon's file `file`, holding `contents`, written when it is not there as it should be:
/// its folder made 0700 and the file replaced whole, 0600 (S4).
fn written(file: &Path, contents: &str) -> std::io::Result<()> {
    if std::fs::read_to_string(file).is_ok_and(|there| there == contents) {
        return Ok(());
    }
    if let Some(folder) = file.parent() {
        Native::private_folders(folder)?;
    }
    localixd_fs::builds::replace_private(file, contents.as_bytes())
        .map_err(|error| std::io::Error::other(error.to_string()))
}
