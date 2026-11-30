//! The person's account as the system keeps it: the shell they log in with. An app started by
//! the Finder, the Dock or `serve` with a bare environment may have no `SHELL`; the account
//! still names their shell, and a terminal must open that one, never a stand-in.

use std::ffi::CStr;

/// The person's login shell: `SHELL` when the app was given one, else the shell their account
/// names, else the system's default.
pub fn shell() -> String {
    shell_from(std::env::var("SHELL").ok(), account_shell())
}

/// [`shell`] for what the environment and the account say.
pub(crate) fn shell_from(env: Option<String>, account: Option<String>) -> String {
    [env, account]
        .into_iter()
        .flatten()
        .find(|shell| shell.starts_with('/'))
        .unwrap_or_else(|| DEFAULT.into())
}

/// The shell a new account gets on this system.
const DEFAULT: &str = if cfg!(target_os = "macos") {
    "/bin/zsh"
} else {
    "/bin/sh"
};

/// The shell the user database names for this user.
fn account_shell() -> Option<String> {
    // SAFETY: getuid takes nothing and cannot fail.
    let uid = unsafe { libc::getuid() };
    // SAFETY: getpwuid returns a pointer into static storage or null, read here at once and
    // copied before anything else could call it on this thread.
    let entry = unsafe { libc::getpwuid(uid) };
    if entry.is_null() {
        return None;
    }
    // SAFETY: a non-null entry's pw_shell is a NUL-terminated string or null.
    let shell = unsafe { (*entry).pw_shell };
    if shell.is_null() {
        return None;
    }
    // SAFETY: checked non-null above; the string lives in the entry's static storage.
    let shell = unsafe { CStr::from_ptr(shell) };
    Some(shell.to_string_lossy().into_owned()).filter(|shell| !shell.is_empty())
}

#[cfg(test)]
#[path = "account_tests.rs"]
mod tests;
