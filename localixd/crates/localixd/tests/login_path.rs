//! A daemon started with a bare environment (a `PATH` of the system's folders alone, as one
//! started by a browser native messaging host, `launchd`, or an app opened from the Dock has)
//! reads the person's login shell environment once at start (`login_path.rs`, LXD-047), including
//! interactive shell startup files where version managers live: the shell's `PATH` comes first on
//! a bare `PATH` and missing non-ephemeral variables are filled in without overwriting existing
//! ones. One started from a terminal keeps its environment as it is (and a detached `serve` keeps
//! its own `PATH` first). The login files here are the test's own, in a home of its own.

#![allow(clippy::unwrap_used, clippy::panic, reason = "test code")]

use std::collections::BTreeMap;

use localixd::log::Logger;
use localixd::login_path;

/// A home whose login and interactive startup files put `/login-only/bin` on `PATH` and set a
/// variable only the shell configures, as a version manager's rc file would.
fn home() -> tempfile::TempDir {
    let home = tempfile::tempdir().unwrap();
    let line = "export PATH=\"/login-only/bin:$PATH\"\nexport MY_LOGIN_TEST=from-shell\nexport LOCALIXD_IGNORED=nope\n";
    for file in [
        ".zprofile",
        ".zshrc",
        ".profile",
        ".bash_profile",
        ".bashrc",
    ] {
        std::fs::write(home.path().join(file), line).unwrap();
    }
    home
}

fn env(home: &tempfile::TempDir, pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
    let mut env = BTreeMap::from([(
        "HOME".to_owned(),
        home.path().to_string_lossy().into_owned(),
    )]);
    env.extend(
        pairs
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned())),
    );
    env
}

// A login shell is Unix's: where the system has none (Windows), the environment is kept.
#[cfg(unix)]
#[tokio::test]
async fn a_bare_environment_takes_the_login_shells_path_and_missing_vars() {
    let home = home();
    let mut bare = env(
        &home,
        &[("PATH", "/usr/bin:/bin"), ("LOCALIXD_KEEP_ME", "mine")],
    );
    login_path::prepare(&mut bare, false, Logger::from_env(None)).await;
    let shell = bare.get("SHELL").unwrap();
    assert!(shell.starts_with('/'), "a shell is named: {shell}");
    let path = bare.get("PATH").unwrap();
    let login_at = path
        .find("/login-only/bin")
        .unwrap_or_else(|| panic!("the login shell's PATH was not loaded: {path}"));
    let sys_at = path
        .find("/usr/bin")
        .unwrap_or_else(|| panic!("system PATH lost: {path}"));
    assert!(
        login_at < sys_at,
        "bare PATH puts the login shell's folders first: {path}"
    );
    assert_eq!(
        bare.get("MY_LOGIN_TEST").map(String::as_str),
        Some("from-shell")
    );
    assert_eq!(bare.get("LOCALIXD_IGNORED"), None);
    assert_eq!(
        bare.get("LOCALIXD_KEEP_ME").map(String::as_str),
        Some("mine")
    );

    let mut system = env(
        &home,
        &[
            ("PATH", "/usr/bin:/bin:/usr/sbin:/sbin"),
            ("SHELL", "/bin/sh"),
        ],
    );
    login_path::prepare(&mut system, false, Logger::from_env(None)).await;
    assert!(
        system["PATH"].contains("/login-only/bin"),
        "{:?}",
        system["PATH"]
    );
    assert_eq!(system["SHELL"], "/bin/sh", "a shell named is kept");
}

#[cfg(unix)]
#[tokio::test]
async fn interactive_login_shell_is_probed_with_plain_fallback() {
    use std::os::unix::fs::PermissionsExt as _;

    let dir = tempfile::tempdir().unwrap();
    let start = localixd_os::LOGIN_ENV_START;
    let end = localixd_os::LOGIN_ENV_END;

    // A fake `zsh` that exposes `/rc-only/bin` and `FROM_RC=yes` only when asked interactively.
    let zsh = dir.path().join("zsh");
    let script = format!(
        "#!/bin/sh\n\
         for a in \"$@\"; do\n\
           if [ \"$a\" = \"-i\" ]; then\n\
             printf '{start}\\000PATH=/rc-only/bin:/usr/bin:/bin\\000FROM_RC=yes\\000{end}\\000'\n\
             exit 0\n\
           fi\n\
         done\n\
         printf '{start}\\000PATH=/plain-only/bin:/usr/bin:/bin\\000{end}\\000'\n"
    );
    std::fs::write(&zsh, script).unwrap();
    std::fs::set_permissions(&zsh, std::fs::Permissions::from_mode(0o755)).unwrap();

    let mut bare = env(
        &dir,
        &[("PATH", "/usr/bin:/bin"), ("SHELL", zsh.to_str().unwrap())],
    );
    login_path::prepare(&mut bare, false, Logger::from_env(None)).await;
    assert!(
        bare["PATH"].starts_with("/rc-only/bin:"),
        "interactive rc path must come first: {}",
        bare["PATH"]
    );
    assert_eq!(bare.get("FROM_RC").map(String::as_str), Some("yes"));

    // If the interactive invocation fails (broken rc file), fall back to plain `-l -c`.
    let fallback_script = format!(
        "#!/bin/sh\n\
         for a in \"$@\"; do\n\
           if [ \"$a\" = \"-i\" ]; then\n\
             exit 1\n\
           fi\n\
         done\n\
         printf '{start}\\000PATH=/plain-only/bin:/usr/bin:/bin\\000FROM_PLAIN=yes\\000{end}\\000'\n"
    );
    std::fs::write(&zsh, fallback_script).unwrap();
    let mut falling_back = env(
        &dir,
        &[("PATH", "/usr/bin:/bin"), ("SHELL", zsh.to_str().unwrap())],
    );
    login_path::prepare(&mut falling_back, false, Logger::from_env(None)).await;
    assert!(
        falling_back["PATH"].starts_with("/plain-only/bin:"),
        "fallback login path must be used: {}",
        falling_back["PATH"]
    );
    assert_eq!(
        falling_back.get("FROM_PLAIN").map(String::as_str),
        Some("yes")
    );
}

#[cfg(unix)]
#[tokio::test]
async fn an_environment_from_a_terminal_is_kept() {
    let home = home();
    let own = [
        ("PATH", "/opt/tools/bin:/usr/bin:/bin"),
        ("SHELL", "/bin/sh"),
    ];
    let mut env = env(&home, &own);
    let before = env.clone();
    login_path::prepare(&mut env, false, Logger::from_env(None)).await;
    assert_eq!(env, before);
    let mut unnamed = env.clone();
    unnamed.remove("SHELL");
    login_path::prepare(&mut unnamed, false, Logger::from_env(None)).await;
    assert_eq!(
        unnamed["PATH"], before["PATH"],
        "a shell is named, its PATH kept"
    );
    assert!(unnamed["SHELL"].starts_with('/'));
    login_path::prepare(&mut env, true, Logger::from_env(None)).await;
    assert!(
        env["PATH"].starts_with("/opt/tools/bin:"),
        "a detached non-bare env keeps its own PATH first: {}",
        env["PATH"]
    );
    assert!(
        env["PATH"].contains("/login-only/bin"),
        "a detached one is widened as before"
    );
}

#[cfg(windows)]
#[tokio::test]
async fn where_the_system_has_no_login_shell_the_environment_is_kept() {
    let home = home();
    let root = std::env::var("SYSTEMROOT").unwrap();
    let path = format!(r"{root}\System32;{root}");
    let mut env = env(&home, &[("PATH", path.as_str())]);
    let before = env.clone();
    login_path::prepare(&mut env, false, Logger::from_env(None)).await;
    assert_eq!(env, before);
    login_path::prepare(&mut env, true, Logger::from_env(None)).await;
    assert_eq!(env, before, "a detached one too");
}
