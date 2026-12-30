//! R6: the operating system is a strategy at the edge. What names one system (a `cfg` on it, its
//! own `std::os` extensions, its system-call crate, its socket types, its paths and variables)
//! is written only in the system crate `os` and in an adapter's `src/os/` module, each port with
//! one implementation per system, composed once; every other file is the same on every system.

use std::path::Path;

use super::{LAYERS, TEST_ONLY, crates_dir, dependencies, test_file, working_code};

/// Where a system may be named: the system crate whole, and these adapters' `os` modules (the
/// file `os.rs`, the ports and their one composition, and the folder `os/` of each system's).
const OS_PLACES: [&str; 6] = [
    "os/src",
    "process/src/os",
    "transport/src/os",
    "fs/src/os",
    "speech/src/os",
    "voice/src/os",
];

/// The crates that may take a system's own crate (`rustix`, `libc`, `windows-sys`).
const OS_CRATES: [&str; 2] = ["os", "process"];

/// A system's own crates: system calls one system has.
const SYSTEM_VENDORS: [&str; 4] = ["rustix", "libc", "windows-sys", "nix"];

/// How code names one system: a `cfg` on it, its extensions of std, its crates, its socket
/// types, a process group, and the Unix paths and variables an upper layer would branch on.
const OS_WORDS: [&str; 24] = [
    "cfg(unix",
    "cfg(windows",
    "cfg!(unix",
    "cfg!(windows",
    "cfg_attr(unix",
    "cfg_attr(windows",
    "not(unix",
    "not(windows",
    "any(unix",
    "any(windows",
    "target_os",
    "target_family",
    "std::os::",
    "::unix::",
    "::windows::",
    "rustix::",
    "libc::",
    "windows_sys",
    "UnixListener",
    "UnixStream",
    "process_group(",
    "\"/bin/sh\"",
    "\"HOME\"",
    "\"SHELL\"",
];

/// Whether `path` is in one of [`OS_PLACES`]: the place's file (`os.rs`) or under its folder.
fn in_os_place(path: &Path) -> bool {
    let crates = crates_dir();
    OS_PLACES.iter().any(|place| {
        let place = crates.join(place);
        path.starts_with(&place) || *path == place.with_extension("rs")
    })
}

/// R6: no working code outside [`OS_PLACES`] names a system; the test files, the
/// `#[cfg(test)]` tails and the test crates are not working code (a test of one system's
/// behaviour says so itself).
#[test]
fn r6_the_system_is_named_only_at_the_edge() {
    let mut named = Vec::new();
    for (dir, _) in LAYERS.iter().filter(|(dir, _)| !TEST_ONLY.contains(dir)) {
        let src = crates_dir().join(dir).join("src");
        for (path, code) in working_code(dir) {
            if test_file(&src, &path) || in_os_place(&path) {
                continue;
            }
            for word in OS_WORDS.iter().filter(|word| code.contains(**word)) {
                let shown = path.strip_prefix(crates_dir()).unwrap_or(&path);
                named.push(format!("{}: {word}", shown.display()));
            }
        }
    }
    assert!(
        named.is_empty(),
        "R6, the system is a port's adapter (`os`), never an upper layer's branch:\n{}",
        named.join("\n")
    );
}

/// R6: only the crates with a system's adapter take a system's own crate.
#[test]
fn r6_only_the_edge_takes_a_system_crate() {
    for (dir, _) in LAYERS {
        if OS_CRATES.contains(dir) {
            continue;
        }
        for (name, _) in dependencies(dir) {
            assert!(
                !SYSTEM_VENDORS.contains(&name.as_str()),
                "{dir} takes {name}: a system's calls belong in `os` or an adapter's `src/os/` (R6)"
            );
        }
    }
}
