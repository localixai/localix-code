//! A session's file found by its id under the folder its harness keeps sessions in: the daemon
//! looks for it once, when it first needs to compare the file (`sessions/outside.rs` of the core),
//! and never follows the folder. Harnesses lay their folders out each their own way (by project,
//! by date), so the walk goes by name alone: the newest regular file whose name holds the id.
//! Bounded (S6): at most [`FIND_DEPTH`] folders down and [`FIND_ENTRIES`] entries read; links are
//! not followed, so a loop cannot hold it.

use std::collections::VecDeque;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use crate::Error;

/// How many folders below the root the walk goes.
pub const FIND_DEPTH: usize = 6;

/// How many entries the walk reads at most before it gives up.
pub const FIND_ENTRIES: usize = 200_000;

/// The newest regular file under `root` whose name holds `name`; `None` when there is none.
/// A walk that reaches its bounds answers with the newest it had seen.
///
/// # Errors
/// [`Error::Io`] when the root itself cannot be read (it is gone, or no folder); a folder below
/// it that cannot be read is passed over.
pub fn find(root: &Path, name: &str) -> Result<Option<PathBuf>, Error> {
    if name.is_empty() {
        return Ok(None);
    }
    let mut folders = VecDeque::from([(root.to_path_buf(), 0_usize)]);
    let mut read = 0_usize;
    let mut best: Option<(SystemTime, PathBuf)> = None;
    while let Some((folder, depth)) = folders.pop_front() {
        let entries = match fs::read_dir(&folder) {
            Ok(entries) => entries,
            Err(error) if folder == root => return Err(Error::io("read_dir", root)(error)),
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            read += 1;
            if read > FIND_ENTRIES {
                return Ok(best.map(|(_, path)| path));
            }
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_dir() {
                if depth < FIND_DEPTH {
                    folders.push_back((entry.path(), depth + 1));
                }
                continue;
            }
            if !kind.is_file() || !entry.file_name().to_string_lossy().contains(name) {
                continue;
            }
            let at = entry
                .metadata()
                .and_then(|meta| meta.modified())
                .unwrap_or(SystemTime::UNIX_EPOCH);
            if best.as_ref().is_none_or(|(newest, _)| at > *newest) {
                best = Some((at, entry.path()));
            }
        }
    }
    Ok(best.map(|(_, path)| path))
}
