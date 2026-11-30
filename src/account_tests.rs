//! Tests of `account`: which shell a terminal opens with and without `SHELL`.

use super::*;

#[test]
fn the_environments_shell_comes_first() {
    let shell = shell_from(
        Some("/opt/homebrew/bin/fish".into()),
        Some("/bin/zsh".into()),
    );
    assert_eq!(shell, "/opt/homebrew/bin/fish");
}

#[test]
fn without_shell_in_the_environment_the_accounts_shell_opens() {
    assert_eq!(shell_from(None, Some("/bin/zsh".into())), "/bin/zsh");
    assert_eq!(
        shell_from(Some(String::new()), Some("/bin/zsh".into())),
        "/bin/zsh"
    );
}

#[test]
fn with_neither_the_systems_default_opens_never_a_bare_name() {
    let shell = shell_from(None, None);
    assert!(shell.starts_with('/'), "{shell}");
    assert_eq!(shell_from(Some("sh".into()), None), shell);
}

#[test]
fn this_users_account_names_a_shell() {
    assert!(account_shell().is_some_and(|shell| shell.starts_with('/')));
}
