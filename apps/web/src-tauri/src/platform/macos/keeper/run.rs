//! A program run for the keeper (`curl`, `gzip`, `ssh-keygen`, a copy of localixd): within a
//! deadline, stopped when it is late, its failure told in the last line it said; and a name no
//! other run shares, for the files a run writes beside the keeper's own.

use std::io::Read;
use std::os::unix::fs::OpenOptionsExt as _;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

/// How long a run is let be between two looks at whether it ended.
const PAUSE: Duration = Duration::from_millis(20);

/// `command` run within `most`, quiet; `while_running` is called as it runs (a download's
/// progress is read then). An error says how it failed: what it said last, or how it ended.
pub(crate) fn within(
    command: Command,
    most: Duration,
    while_running: &dyn Fn(),
) -> Result<(), String> {
    within_into(command, Stdio::null(), most, while_running)
}

/// [`within`], what the command says written to `out` (a file: a pipe nobody reads would hold a
/// long answer back).
pub(crate) fn within_into(
    command: Command,
    out: Stdio,
    most: Duration,
    while_running: &dyn Fn(),
) -> Result<(), String> {
    within_from(command, Stdio::null(), out, most, while_running)
}

/// [`within_into`], the command reading `input` (a file: what a signature's check reads).
pub(crate) fn within_from(
    mut command: Command,
    input: Stdio,
    out: Stdio,
    most: Duration,
    while_running: &dyn Fn(),
) -> Result<(), String> {
    let name = command.get_program().to_string_lossy().into_owned();
    let name = name.rsplit('/').next().unwrap_or(&name).to_string();
    let mut child = command
        .stdin(input)
        .stdout(out)
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|why| format!("{name} did not run: {why}"))?;
    // The child is waited for by the one that holds it, and stopped through the same handle.
    let deadline = Instant::now() + most;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => {
                while_running();
                std::thread::sleep(PAUSE);
            }
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("{name} did not end within {}s", most.as_secs()));
            }
            Err(why) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("{name} was lost: {why}"));
            }
        }
    };
    if status.success() {
        return Ok(());
    }
    // A tool that fails says why in a few lines: far less than a pipe holds.
    let mut said = String::new();
    if let Some(mut stderr) = child.stderr.take() {
        let _ = stderr.read_to_string(&mut said);
    }
    let last = said.lines().rfind(|line| !line.trim().is_empty());
    let why = last.map_or_else(|| status.to_string(), |line| line.trim().to_string());
    Err(format!("{name} failed: {why}"))
}

/// What `command` printed, once it ended well within `most`: read by way of a file of its own in
/// the temporary folder, the person's alone, removed after.
pub(crate) fn said(command: Command, most: Duration) -> Result<String, String> {
    let out = std::env::temp_dir().join(format!("localix-code-said-{}", token()));
    let failed = |why: std::io::Error| format!("{}: {why}", out.display());
    let file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&out)
        .map_err(failed)?;
    let ran = within_into(command, file.into(), most, &|| {});
    let said = std::fs::read_to_string(&out).map_err(failed);
    let _ = std::fs::remove_file(&out);
    ran?;
    said
}

/// A name for a run's own files, used once: the process, the moment and a count, in hex. Not a
/// secret, only never the same twice, so two runs at once never write the same file.
pub(crate) fn token() -> String {
    static COUNT: AtomicU64 = AtomicU64::new(0);
    let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
    let nanos = since.map_or(0, |since| since.as_nanos());
    let count = COUNT.fetch_add(1, Ordering::Relaxed);
    format!("{:x}-{nanos:x}-{count:x}", std::process::id())
}

#[cfg(test)]
#[path = "run_tests.rs"]
pub(crate) mod tests;
