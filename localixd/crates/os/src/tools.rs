//! The port of the tools the daemon runs for the person: which file git is run as. Only data and
//! reads of files: the adapters run the program.

use std::collections::BTreeMap;
use std::ffi::OsString;

/// The person's tools, on this system.
pub trait Tools {
    /// The program git is run as, `env` being what it starts with: `git`, found on its `PATH`
    /// when it runs, or the file a launcher of the system's would start, when that is what the
    /// `PATH` finds (macOS's `/usr/bin/git` starts `xcrun` on every run to find the developer
    /// tools' git, which costs more than the git it starts).
    fn git(env: &BTreeMap<String, String>) -> OsString;
}
