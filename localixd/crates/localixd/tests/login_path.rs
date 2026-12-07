//! A daemon started with a bare environment (a `PATH` of the system's folders alone, as one
//! started by the system or an app opened from the Dock has) runs a `shell` terminal, and the
//! harnesses it finds, with the person's login shell's `PATH`, read once at the start
//! (`login_path.rs`); with no `SHELL`, the shell a new account gets is named. One started from a
//! terminal keeps its environment as it is. The login files here are the test's
//! own, in a home of its own.

#![allow(clippy::unwrap_used, clippy::panic, reason = "test code")]

use std::collections::BTreeMap;

use localixd::log::Logger;
use localixd::login_path;

/// A home whose login files put `/login-only/bin` on the `PATH`, as a version manager's would.
fn home() -> tempfile::TempDir {
    let home = tempfile::tempdir().unwrap();
    let line = "export PATH=\"/login-only/bin:$PATH\"\n";
    for file in [".zprofile", ".profile", ".bash_profile"] {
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
async fn a_bare_environment_takes_the_login_shells_path() {
    let home = home();
    let mut bare = env(&home, &[("PATH", "/usr/bin:/bin")]);
    login_path::prepare(&mut bare, false, Logger::from_env(None)).await;
    let shell = bare.get("SHELL").unwrap();
    assert!(shell.starts_with('/'), "a shell is named: {shell}");
    let path = bare.get("PATH").unwrap();
    assert!(path.starts_with("/usr/bin:/bin:"), "its own first: {path}");
    assert!(
        path.contains("/login-only/bin"),
        "the login shell's: {path}"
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
