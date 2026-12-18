//! The test kit's binaries, `fake-agent` (the scripted fake ACP v2 agent) and `fault-agent` (the
//! one that misbehaves), as a daemon under test starts them, and `test-program`, the plain
//! program the process and terminal contract suites start on every system. A test of
//! another package cannot name another package's binaries, so they are built once per test
//! process by the cargo that builds the tests, in the same profile and target folder: a no-op
//! when they are fresh, and never a stale binary.

use std::collections::BTreeMap;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;

/// `fake-agent`, built.
///
/// # Panics
/// When it cannot be built: no run can start without it.
#[must_use]
pub fn fake_agent() -> &'static Path {
    binary("fake-agent")
}

/// `fault-agent`, built.
///
/// # Panics
/// When it cannot be built.
#[must_use]
pub fn fault_agent() -> &'static Path {
    binary("fault-agent")
}

/// `test-program`, built.
///
/// # Panics
/// When it cannot be built.
#[must_use]
pub fn test_program() -> &'static Path {
    binary("test-program")
}

fn binary(name: &str) -> &'static Path {
    static BUILT: OnceLock<BTreeMap<String, PathBuf>> = OnceLock::new();
    BUILT
        .get_or_init(build)
        .get(name)
        .unwrap_or_else(|| panic!("cargo built no {name}"))
}

/// Whether `name` is a variable by which the cargo that runs a test names that test's package.
fn names_the_package(name: &OsStr) -> bool {
    name.to_str().is_some_and(|name| {
        name.starts_with("CARGO_PKG_")
            || [
                "CARGO_MANIFEST_DIR",
                "CARGO_MANIFEST_PATH",
                "CARGO_CRATE_NAME",
                "CARGO_BIN_NAME",
                "CARGO_PRIMARY_PACKAGE",
            ]
            .contains(&name)
    })
}

/// The build of the test kit's binaries, as a person asks it by hand (`scripts/check` does, before
/// the tests). A test process holds its own package's names in the environment
/// (`CARGO_MANIFEST_DIR`, `CARGO_PKG_*`), and a build script that watches one of them (a
/// dependency's does) sees it changed: that crate and everything built on it, the terminal
/// library from its source among them, would be built again by the first test and again by the
/// next plain build, minutes each time. So those names are not handed on.
fn asked() -> Command {
    let cargo = std::env::var_os("CARGO").unwrap_or_else(|| env!("CARGO").into());
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../Cargo.toml");
    let mut command = Command::new(cargo);
    command
        .arg("build")
        .arg("--manifest-path")
        .arg(manifest)
        .args([
            "-p",
            "localixd-testkit",
            "--bins",
            "--quiet",
            "--message-format=json-render-diagnostics",
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit());
    if !cfg!(debug_assertions) {
        command.arg("--release");
    }
    for (name, _) in std::env::vars_os() {
        if names_the_package(&name) {
            command.env_remove(name);
        }
    }
    command
}

/// Builds the test kit's binaries and gives each one's path, as cargo reports it. When
/// `LOCALIXD_TESTKIT_DIR` is set (by `scripts/check` after `test-agents`) and holds all three
/// executables, uses them directly: on APFS, even a fresh `cargo build` unlinks and re-clones the
/// uplifted binaries, which races with concurrent `nextest` processes inspecting or running them.
fn build() -> BTreeMap<String, PathBuf> {
    if let Some(dir) = std::env::var_os("LOCALIXD_TESTKIT_DIR") {
        let dir = PathBuf::from(dir);
        let suffix = std::env::consts::EXE_SUFFIX;
        let ready: BTreeMap<String, PathBuf> = ["fake-agent", "fault-agent", "test-program"]
            .into_iter()
            .filter_map(|name| {
                let path = dir.join(format!("{name}{suffix}"));
                path.is_file().then(|| (name.to_owned(), path))
            })
            .collect();
        if ready.len() == 3 {
            return ready;
        }
    }
    let output = asked().output().unwrap();
    assert!(
        output.status.success(),
        "cargo build -p localixd-testkit --bins failed"
    );
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok())
        .filter(|message| message["reason"] == "compiler-artifact")
        .filter_map(|message| {
            let name = message["target"]["name"].as_str()?.to_owned();
            let path = PathBuf::from(message["executable"].as_str()?);
            Some((name, path))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{asked, names_the_package};
    use std::ffi::OsString;

    #[test]
    fn the_build_is_asked_without_the_names_of_the_test_s_own_package() {
        // Cargo runs this test, so the names are here to hand on.
        assert!(std::env::var_os("CARGO_MANIFEST_DIR").is_some());
        assert!(std::env::var_os("CARGO_PKG_NAME").is_some());
        let command = asked();
        let dropped: Vec<OsString> = command
            .get_envs()
            .filter(|(_, value)| value.is_none())
            .map(|(name, _)| name.to_owned())
            .collect();
        for name in [
            "CARGO_MANIFEST_DIR",
            "CARGO_PKG_NAME",
            "CARGO_PKG_VERSION_MAJOR",
        ] {
            assert!(
                dropped.iter().any(|each| each == name),
                "{name} reaches the build"
            );
        }
        // What says how to build is handed on as it is.
        assert!(dropped.iter().all(|name| names_the_package(name)));
        assert!(!names_the_package("CARGO_TARGET_DIR".as_ref()));
        assert!(!names_the_package("CARGO_HOME".as_ref()));
        assert!(!names_the_package("CARGO_PROFILE_DEV_DEBUG".as_ref()));
    }
}
