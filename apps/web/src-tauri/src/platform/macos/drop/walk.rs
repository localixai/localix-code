//! A dropped place read from the disk: a file's bytes as base64 (no larger than the drops take),
//! and what a folder holds, each folder before what is in it, so the page makes a folder before
//! it writes into it. Links are not followed: a folder that points elsewhere is not walked out of.

use std::path::Path;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde::Serialize;

/// The most entries a dropped folder may hold: past it the drop is refused, not cut short.
const MOST_ENTRIES: usize = 5000;

/// One entry under a dropped folder: its path from the folder (`/`-separated), whether it is a
/// folder, and its size in bytes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct Walked {
    pub(super) path: String,
    pub(super) folder: bool,
    pub(super) size: u64,
}

/// The file at `path` as base64, when it holds at most `most` bytes.
pub(super) fn read(path: &Path, most: u64) -> Result<String, String> {
    let shown = path.display();
    let meta = std::fs::symlink_metadata(path).map_err(|why| format!("{shown}: {why}"))?;
    if meta.file_type().is_symlink() || !meta.is_file() {
        return Err(format!("{shown} is not a regular file"));
    }
    if meta.len() > most {
        return Err(format!("{shown} is over 25 MB"));
    }
    let bytes = std::fs::read(path).map_err(|why| format!("{shown}: {why}"))?;
    Ok(STANDARD.encode(bytes))
}

/// Every folder and file under `root`, in order, folders first at each level, each level by name.
pub(super) fn walk(root: &Path) -> Result<Vec<Walked>, String> {
    let mut all = vec![];
    let mut waiting = vec![String::new()];
    while let Some(under) = waiting.pop() {
        let dir = if under.is_empty() {
            root.to_path_buf()
        } else {
            root.join(&under)
        };
        let read = std::fs::read_dir(&dir).map_err(|why| format!("{}: {why}", dir.display()))?;
        let mut here: Vec<Walked> = vec![];
        for entry in read.filter_map(Result::ok) {
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_symlink() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            let path = if under.is_empty() {
                name
            } else {
                format!("{under}/{name}")
            };
            let size = if kind.is_dir() {
                0
            } else {
                entry.metadata().map_or(0, |m| m.len())
            };
            here.push(Walked {
                path,
                folder: kind.is_dir(),
                size,
            });
        }
        here.sort_by(|a, b| b.folder.cmp(&a.folder).then_with(|| a.path.cmp(&b.path)));
        // Folders are walked in their order: pushed last to first, taken first to last.
        waiting.extend(
            here.iter()
                .rev()
                .filter(|one| one.folder)
                .map(|one| one.path.clone()),
        );
        all.extend(here);
        if all.len() > MOST_ENTRIES {
            return Err(format!(
                "{} holds more than {MOST_ENTRIES} files",
                root.display()
            ));
        }
    }
    Ok(all)
}
