//! A copy of localixd asked a question on its command line (`localixd harnesses --json`,
//! `localixd stop`), within a deadline as the app runs any helper, with the `PATH` its chats'
//! links have; what it printed comes back.

use std::ffi::OsStr;
use std::path::Path;
use std::process::Command;
use std::time::Duration;

/// What `program args` prints, run with `path` as its `PATH` when given, for at most `most`.
///
/// # Errors
///
/// Why it could not run, or ended without success or within its time.
pub fn ask(
    program: &Path,
    args: &[&str],
    path: Option<&OsStr>,
    most: Duration,
) -> Result<Vec<u8>, String> {
    let out = std::env::temp_dir().join(format!("localix-code-localixd-said-{}", crate::token()));
    let file = std::fs::File::create(&out).map_err(|why| format!("{}: {why}", out.display()))?;
    let mut command = Command::new(program);
    command.args(args);
    if let Some(path) = path {
        command.env("PATH", path);
    }
    let ran = crate::fetch::within_into(command, file.into(), most, &|| {});
    let said = std::fs::read(&out).map_err(|why| why.to_string());
    let _ = std::fs::remove_file(&out);
    ran?;
    said
}
