//! The shell a terminal of the `shell` source runs (`terminals.shell`): the person's login shell
//! by `SHELL` when it is an absolute path, else `/bin/sh`, with the base environment alone (S3).
//! zsh and bash are made to say what the daemon tells clients of a shell (its prompt, a command's
//! start and end, OSC 133; its folder, OSC 7) with nothing of the person's touched: each reads a
//! file of the daemon's own folder first (`shell/zsh/.zshenv` through `ZDOTDIR`, then the
//! person's own files; `shell/bash/bashrc` through `--rcfile`, which reads a login bash's files),
//! written there at start when it is not there as it should be (0600 in the 0700 folder, S4).
//! Another shell starts as it is, and is read if it says those itself. A file that cannot be
//! written starts the shell as it is, said in the log.

use std::collections::BTreeMap;
use std::os::unix::fs::DirBuilderExt as _;
use std::path::{Path, PathBuf};

use localixd_core::{Launch, Level, Log};

use crate::log::Logger;

/// What zsh reads in place of the person's `.zshenv`.
const ZSHENV: &str = include_str!("shell_marks/zshenv");
/// What bash reads in place of a login shell's files, which it reads itself.
const BASHRC: &str = include_str!("shell_marks/bashrc");
/// Where the zsh file hands the person's own `ZDOTDIR` back.
const OWN_ZDOTDIR: &str = "LOCALIXD_ZDOTDIR";

/// The shell a `shell` terminal runs, from the daemon's environment `env`, with its file kept in
/// the daemon's folder `home`.
pub fn launch(env: &BTreeMap<String, String>, home: &Path, log: Logger) -> Launch {
    let program = (env.get("SHELL"))
        .filter(|shell| shell.starts_with('/'))
        .map_or("/bin/sh", String::as_str);
    let mut launch = Launch {
        argv: vec![program.to_owned(), "-l".to_owned()],
        env: localixd_config::environment::harness_environment(env, &[]),
    };
    let name = Path::new(program)
        .file_name()
        .and_then(|name| name.to_str());
    let folder = home.join("shell");
    let marked = match name {
        Some("zsh") => written(&folder.join("zsh"), ".zshenv", ZSHENV).map(|zdotdir| {
            // Its own ZDOTDIR is handed along, for the file to put back.
            if let Some(own) = env.get("ZDOTDIR") {
                launch.env.insert(OWN_ZDOTDIR.to_owned(), own.clone());
            }
            launch
                .env
                .insert("ZDOTDIR".to_owned(), zdotdir.to_string_lossy().into_owned());
        }),
        Some("bash") => written(&folder.join("bash"), "bashrc", BASHRC).map(|bash| {
            // A login bash reads no file it can be handed: this one starts as a shell that does,
            // and the file reads what a login shell would.
            let rcfile = bash.join("bashrc").to_string_lossy().into_owned();
            launch.argv = vec![program.to_owned(), "--rcfile".to_owned(), rcfile];
        }),
        _ => return launch,
    };
    if let Err(error) = marked {
        let unmarked = Log::new(Level::Warn, "terminal.shell_unmarked")
            .with("shell", program)
            .with("error", error.to_string());
        log.write(&unmarked);
    }
    launch
}

/// `folder` with the daemon's file `name` in it, holding `contents`, written when it is not there
/// as it should be: the folder made 0700 and the file replaced whole, 0600 (S4).
fn written(folder: &Path, name: &str, contents: &str) -> std::io::Result<PathBuf> {
    let file = folder.join(name);
    if std::fs::read_to_string(&file).is_ok_and(|there| there == contents) {
        return Ok(folder.to_owned());
    }
    std::fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(folder)?;
    localixd_fs::builds::replace_private(&file, contents.as_bytes())
        .map_err(|error| std::io::Error::other(error.to_string()))?;
    Ok(folder.to_owned())
}
