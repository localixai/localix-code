//! [`Shell`]: the shell named is one that runs here, and its marks are kept where it is told.

use std::collections::BTreeMap;
use std::path::Path;

use localixd_os::{Native, Shell as _};

#[test]
fn an_environment_that_names_no_shell_is_given_one_that_runs() {
    let mut env = BTreeMap::new();
    Native::name_default(&mut env);
    let program = Native::program(&env);
    assert!(Path::new(&program).is_file(), "{program}");
    assert!(Path::new(&Native::program(&BTreeMap::new())).is_file());
    assert_eq!(Native::login(&program).first(), Some(&program));
}

#[test]
fn the_login_shell_prints_a_path() {
    // A system with no login shell has the person's `PATH` in the daemon's own.
    let Some(print_path) = Native::print_path() else {
        return;
    };
    let program = Native::program(&BTreeMap::new());
    let printed = std::process::Command::new(&program)
        .args(print_path)
        .env_clear()
        .env("PATH", std::env::join_paths(Native::system_path()).unwrap())
        .output()
        .unwrap();
    assert!(printed.status.success());
    let text = String::from_utf8_lossy(&printed.stdout);
    let last = text.lines().last().unwrap_or_default();
    assert!(
        std::env::split_paths(last).any(|dir| dir.is_absolute()),
        "{text}"
    );
}

#[test]
fn a_shell_with_marks_keeps_its_file_in_the_folder_it_is_given() {
    let folder = std::env::temp_dir().join("marks");
    let mut env = BTreeMap::new();
    Native::name_default(&mut env);
    let program = Native::program(&env);
    // A shell that is made to say its marks keeps its file there, and says what to start with.
    if let Some(marked) = Native::marks(&program, &folder, &env) {
        assert!(
            marked.file.starts_with(&folder),
            "{}",
            marked.file.display()
        );
        assert_ne!(marked.contents, "");
        assert!(marked.argv.is_some() || !marked.env.is_empty());
    }
    assert!(Native::marks("/no/such/shell-of-nobody", &folder, &env).is_none());
}
