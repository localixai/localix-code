//! The daemon's own program followed: when the file `serve` was started from is replaced (an
//! install relinks `~/.local/bin/localixd` to a new version; npm writes a new file in place of
//! the old), the shell is told [`Input::Retire`](localixd_core::Input::Retire) once, and the
//! daemon ends when nothing runs in it; its clients' `acp` then start the new one, or it runs the
//! new one itself (`crate::restart`). The file is the one its starter named (`argv[0]`, found on `PATH` when it is a bare name, so a link is kept
//! as a link), and it is followed by the folders of the link and of what it points to: a settled
//! change there reads the file's identity again (E5: an event, then a read at use). A file gone
//! is waited for; only a file there with another identity retires the daemon.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::probes::FileStamp;

/// The file this program runs from as its starter named it: `argv[0]` when it is a path (made
/// absolute), else the first of that name on `PATH`; this process's own file when that is not
/// the same file (a starter may name it anything).
///
/// # Errors
/// What the system said when this process's own file is unknown.
pub fn program_file(env: &BTreeMap<String, String>) -> std::io::Result<PathBuf> {
    let own = std::env::current_exe()?;
    let cwd = std::env::current_dir().unwrap_or_else(|_unknown| PathBuf::from("/"));
    let named = std::env::args_os().next().and_then(|first| {
        let first = first.to_string_lossy().into_owned();
        let path = env.get("PATH").map(String::as_str);
        localixd_fs::command::find_command(&first, path, &cwd)
    });
    let same = |named: &PathBuf| {
        FileStamp::of(named)
            .zip(FileStamp::of(&own))
            .is_some_and(|(a, b)| a == b)
    };
    Ok(named.filter(same).unwrap_or(own))
}

/// The program's file followed for a replacement.
#[derive(Debug)]
pub struct BinaryFollow {
    file: PathBuf,
    seen: FileStamp,
}

impl BinaryFollow {
    /// Follows the file this program runs from; none when it cannot be read.
    #[must_use]
    pub fn of(env: &BTreeMap<String, String>) -> Option<Self> {
        let file = program_file(env).ok()?;
        let seen = FileStamp::of(&file)?;
        Some(Self { file, seen })
    }

    /// The folders to watch: the file's and its link's target's, each once.
    pub(super) fn folders(&self) -> Vec<String> {
        let mut folders: Vec<String> = Vec::with_capacity(2);
        for path in [&self.file, &self.seen.real] {
            if let Some(folder) = path.parent() {
                let folder = folder.to_string_lossy().into_owned();
                if !folders.contains(&folder) {
                    folders.push(folder);
                }
            }
        }
        folders
    }

    /// The file it follows, for the log.
    #[must_use]
    pub fn file(&self) -> &Path {
        &self.file
    }

    /// Whether the file is there now as another file than at start (read off the task).
    pub(super) async fn replaced(&self) -> bool {
        let file = self.file.clone();
        let now = tokio::task::spawn_blocking(move || FileStamp::of(&file)).await;
        matches!(now, Ok(Some(now)) if now != self.seen)
    }
}
