//! Where a command is: a name with a separator of folders (`/`; on Windows `\` too) is that path,
//! made absolute against the daemon's folder; a bare name is the first executable file of that
//! name in the folders of `PATH`, in order, as std splits a `PATH` on this system, each name tried
//! as the system runs one (`localixd_os::PrivateFiles::program_files`: with a program's extension
//! on Windows). Symbolic links are followed, as a shell follows them.

use std::path::{Path, PathBuf};

use localixd_os::{Native, PrivateFiles as _};

/// The absolute path `command` runs from, given the daemon's `PATH` and its working folder;
/// none when it is nowhere to be run.
#[must_use]
pub fn find_command(command: &str, path: Option<&str>, cwd: &Path) -> Option<PathBuf> {
    if command.is_empty() {
        return None;
    }
    if command.contains(std::path::is_separator) {
        let candidate = cwd.join(command);
        return runnable(&candidate).then_some(candidate);
    }
    let names = Native::program_files(command);
    std::env::split_paths(path?)
        .filter(|folder| !folder.as_os_str().is_empty())
        .flat_map(|folder| names.iter().map(move |name| folder.join(name)))
        .find(|candidate| candidate.is_absolute() && runnable(candidate))
}

/// Whether a path is a file someone may execute.
fn runnable(path: &Path) -> bool {
    std::fs::metadata(path)
        .is_ok_and(|found| found.is_file() && Native::is_executable(path, &found))
}
