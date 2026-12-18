//! The login shell's `PATH` and environment, read once when a detached `serve`, or a daemon with
//! a bare environment, boots (LXD-047, R6, S3, S6, S7). Harnesses are found on the daemon's
//! `PATH` and start with its base environment, and so do `shell` terminals (`shell_marks.rs`);
//! a daemon started by a browser native messaging host, `launchd`, or an app opened from the Dock
//! inherits only the system's short `PATH` and lacks variables configured in the person's shell
//! startup files. So the person's login shell is asked for its environment once at start
//! (`localixd_os::Shell::login_env`, literal arguments, one deadline, bounded output; falling back
//! to `login_env_plain` if an interactive startup file fails or times out). When the daemon's own
//! `PATH` is bare, the shell's `PATH` comes first so user tools win over system directories; missing
//! non-ephemeral variables from the shell are filled in without overwriting existing ones. A shell
//! that fails, is late, or prints nothing readable changes nothing, said in the log without values
//! (S7).

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::Duration;

use localixd_core::{Level, Log};
use localixd_os::{LOGIN_ENV_END, LOGIN_ENV_START, Native, Shell as _};
use localixd_process::{Ended, Exit, Program, Run};

use crate::log::Logger;

/// How long the interactive login shell may take: enough for version managers without stalling boot.
const SHELL_WITHIN: Duration = Duration::from_secs(5);

/// How long the non-interactive login-shell fallback may take when the interactive probe fails.
const FALLBACK_WITHIN: Duration = Duration::from_secs(3);

/// The most of the shell's output read: a full environment plus any startup banner (S6).
const SHELL_OUTPUT_BYTES: usize = 256 * 1024;

/// Shell-internal ephemeral variables never imported into the daemon's environment.
const EPHEMERAL: [&str; 19] = [
    "_",
    "SHLVL",
    "PWD",
    "OLDPWD",
    "PS1",
    "PS2",
    "PS3",
    "PS4",
    "PROMPT",
    "RPROMPT",
    "PIPESTATUS",
    "RANDOM",
    "SECONDS",
    "LINENO",
    "FUNCNAME",
    "BASH_EXECUTION_STRING",
    "ZSH_EXECUTION_STRING",
    "ZDOTDIR",
    "TERM_SESSION_ID",
];

/// Readies the daemon's environment `env` before anything is started with it. One that names no
/// absolute `SHELL` is given the shell a new account gets. A bare one (a `PATH` of the system's
/// folders alone, or none: the daemon was started by a native host, launchd, or an app opened from
/// the Dock) is given the login shell's `PATH` (shell-first) and missing environment variables,
/// and so is a `serve` started `detached` (keeping its own `PATH` first when non-bare). One
/// started directly from a terminal with a non-bare `PATH` is kept as it is.
pub async fn prepare(env: &mut BTreeMap<String, String>, detached: bool, log: Logger) {
    Native::name_default(env);
    let bare = system_path(env.get("PATH").map_or("", String::as_str));
    if detached || bare {
        widen_env(env, bare, log).await;
    }
}

/// Whether `path` holds only the system's folders, or none.
fn system_path(path: &str) -> bool {
    std::env::split_paths(path)
        .filter(|dir| !dir.as_os_str().is_empty())
        .all(|dir| {
            dir.to_str()
                .is_some_and(|dir| Native::system_path().contains(&dir))
        })
}

/// Reads the login shell's environment again and merges its `PATH` folders and missing variables
/// into `env`; where the system has no login shell, nothing changes.
pub async fn widen(env: &mut BTreeMap<String, String>, log: Logger) {
    let bare = system_path(env.get("PATH").map_or("", String::as_str));
    widen_env(env, bare, log).await;
}

async fn widen_env(env: &mut BTreeMap<String, String>, bare: bool, log: Logger) {
    let shell = Native::program(env);
    let Some(args) = Native::login_env(&shell) else {
        return;
    };
    let mut read = ask_shell(&shell, args, env, SHELL_WITHIN, log).await;
    if read.is_none()
        && let Some(plain) = Native::login_env_plain()
        && plain != args
    {
        read = ask_shell(&shell, plain, env, FALLBACK_WITHIN, log).await;
    }
    let Some(mut shell_env) = read else {
        return;
    };
    let shell_path = shell_env.remove("PATH").unwrap_or_default();
    let own = env.get("PATH").map_or("", String::as_str);
    let (merged, added_path) = merge_path(own, &shell_path, bare);
    if !merged.is_empty() {
        env.insert("PATH".to_owned(), merged);
    }
    let added_env = merge_vars(env, shell_env);
    log.write(
        &Log::new(Level::Info, "path.widened")
            .with("added", added_path)
            .with("env_added", added_env),
    );
}

async fn ask_shell(
    shell: &str,
    args: &[&str],
    env: &BTreeMap<String, String>,
    within: Duration,
    log: Logger,
) -> Option<BTreeMap<String, String>> {
    let run = Run::new(Program::new(shell).args(args).env(env.iter()))
        .limit(SHELL_OUTPUT_BYTES)
        .deadline(within);
    let stdout = match localixd_process::run(&run).await {
        Ok(output) if output.ended == Ended::Exit(Exit::Code(0)) && !output.cut => {
            String::from_utf8_lossy(&output.stdout).into_owned()
        }
        Ok(output) => {
            let why = Log::new(Level::Warn, "path.shell_failed")
                .with("shell", shell)
                .with("ended", format!("{:?}", output.ended));
            log.write(&why);
            return None;
        }
        Err(error) => {
            log.write(&Log::new(Level::Warn, "path.shell_failed").with("error", error));
            return None;
        }
    };
    let parsed = parse_env(&stdout);
    if parsed.is_none() {
        log.write(&Log::new(Level::Warn, "path.shell_unread").with("shell", shell));
    }
    parsed
}

/// Parses the framed environment emitted by `Shell::login_env` (either NUL-delimited `env -0` or
/// newline-delimited `env`), or a single `PATH` line when a stub shell prints only a path.
fn parse_env(stdout: &str) -> Option<BTreeMap<String, String>> {
    if let Some((_, after_start)) = stdout.split_once(LOGIN_ENV_START)
        && let Some((body, _)) = after_start.split_once(LOGIN_ENV_END)
    {
        let sep = if body.contains('\0') { '\0' } else { '\n' };
        let mut vars = BTreeMap::new();
        for entry in body.split(sep) {
            let entry = entry.trim_matches('\r');
            if let Some((key, value)) = entry.split_once('=')
                && valid_key(key)
            {
                vars.insert(key.to_owned(), value.to_owned());
            }
        }
        return (!vars.is_empty()).then_some(vars);
    }
    let last = stdout.lines().last()?.trim();
    let looks_like_path =
        !last.contains('\0') && std::env::split_paths(last).any(|dir| dir.is_absolute());
    looks_like_path.then(|| BTreeMap::from([("PATH".to_owned(), last.to_owned())]))
}

fn valid_key(key: &str) -> bool {
    !key.is_empty() && !key.contains(['\0', '\n', '\r', '='])
}

/// Merges `own` and `shell` `PATH` entries once each; `shell` comes first when `bare` so user
/// directories take precedence over the system's minimal `PATH`.
fn merge_path(own: &str, shell: &str, bare: bool) -> (String, usize) {
    let own_dirs: Vec<PathBuf> = std::env::split_paths(own)
        .filter(|dir| !dir.as_os_str().is_empty())
        .collect();
    let shell_dirs: Vec<PathBuf> = std::env::split_paths(shell)
        .filter(|dir| !dir.as_os_str().is_empty())
        .collect();
    let (first, second) = if bare {
        (&shell_dirs, &own_dirs)
    } else {
        (&own_dirs, &shell_dirs)
    };
    let mut dirs: Vec<PathBuf> =
        Vec::with_capacity(own_dirs.len().saturating_add(shell_dirs.len()));
    for dir in first.iter().chain(second.iter()) {
        if !dirs.contains(dir) {
            dirs.push(dir.clone());
        }
    }
    let added = dirs.iter().filter(|dir| !own_dirs.contains(dir)).count();
    let joined = std::env::join_paths(&dirs).ok().map_or_else(
        || own.to_owned(),
        |value| value.to_string_lossy().into_owned(),
    );
    (joined, added)
}

/// Inserts missing non-ephemeral variables from `shell_env` into `env`, never overwriting existing
/// caller values or `LOCALIXD_*` overrides.
fn merge_vars(env: &mut BTreeMap<String, String>, shell_env: BTreeMap<String, String>) -> usize {
    let mut added = 0_usize;
    for (key, value) in shell_env {
        if env.contains_key(&key)
            || key.starts_with("LOCALIXD_")
            || EPHEMERAL.contains(&key.as_str())
        {
            continue;
        }
        env.insert(key, value);
        added = added.saturating_add(1);
    }
    added
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use localixd_os::{LOGIN_ENV_END, LOGIN_ENV_START, Native, Shell as _};

    use super::{merge_path, merge_vars, parse_env, system_path};

    #[test]
    fn a_path_of_the_systems_folders_alone_is_bare() {
        let joined = |dirs: &[&str]| std::env::join_paths(dirs).unwrap().into_string().unwrap();
        let system = Native::system_path();
        assert!(system_path(&joined(system)));
        assert!(system_path(""));
        let more = [&["/opt/homebrew/bin"], system].concat();
        assert!(!system_path(&joined(&more)));
    }

    #[test]
    fn framed_nul_env_ignores_banners_and_preserves_multiline_values() {
        let raw = format!(
            "Welcome banner!\n{LOGIN_ENV_START}\0PATH=/opt/nvm/bin:/usr/bin\0LANG=en_US.UTF-8\0MULTI=a\nb\0{LOGIN_ENV_END}\nbye\n"
        );
        let vars = parse_env(&raw).unwrap();
        assert_eq!(vars["PATH"], "/opt/nvm/bin:/usr/bin");
        assert_eq!(vars["LANG"], "en_US.UTF-8");
        assert_eq!(vars["MULTI"], "a\nb");
    }

    #[test]
    fn bare_path_fallback_reads_last_line_and_rejects_noise() {
        let raw = "Welcome!\n/a/bin:/usr/bin";
        let vars = parse_env(raw).unwrap();
        assert_eq!(vars["PATH"], "/a/bin:/usr/bin");
        assert_eq!(parse_env("no path here"), None);
        assert_eq!(parse_env(""), None);
    }

    #[test]
    fn bare_path_puts_shell_first_and_non_bare_keeps_own_first() {
        let joined = |dirs: &[&str]| std::env::join_paths(dirs).unwrap().into_string().unwrap();
        let (shell_first, added) = merge_path(
            &joined(&["/usr/bin", "/bin"]),
            &joined(&["/opt/n/bin", "/usr/bin", "/opt/n/bin"]),
            true,
        );
        assert_eq!(shell_first, joined(&["/opt/n/bin", "/usr/bin", "/bin"]));
        assert_eq!(added, 1);
        let (own_first, added) = merge_path(
            &joined(&["/my/bin", "/usr/bin"]),
            &joined(&["/opt/n/bin", "/usr/bin"]),
            false,
        );
        assert_eq!(own_first, joined(&["/my/bin", "/usr/bin", "/opt/n/bin"]));
        assert_eq!(added, 1);
    }

    #[test]
    fn merge_vars_fills_missing_without_overwriting_existing_or_ephemeral() {
        let mut env = BTreeMap::from([("LANG".to_owned(), "C".to_owned())]);
        let shell = BTreeMap::from([
            ("LANG".to_owned(), "en_US.UTF-8".to_owned()),
            ("NVM_DIR".to_owned(), "/home/u/.nvm".to_owned()),
            ("LOCALIXD_HOME".to_owned(), "/bad".to_owned()),
            ("SHLVL".to_owned(), "2".to_owned()),
            ("PWD".to_owned(), "/elsewhere".to_owned()),
        ]);
        let added = merge_vars(&mut env, shell);
        assert_eq!(added, 1);
        assert_eq!(env["LANG"], "C");
        assert_eq!(env["NVM_DIR"], "/home/u/.nvm");
        assert!(!env.contains_key("LOCALIXD_HOME"));
        assert!(!env.contains_key("SHLVL"));
        assert!(!env.contains_key("PWD"));
    }
}
