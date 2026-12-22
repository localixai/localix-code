//! [`CheckedPaths`] on Windows, which has no call that refuses a link anywhere on a path: the name
//! at a path's end is not followed, and the folders before it are as the path finds them.

use std::fs::{self, File, Metadata, OpenOptions};
use std::io;
use std::os::windows::fs::{MetadataExt as _, OpenOptionsExt as _};
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

use windows_sys::Win32::Storage::FileSystem::{
    FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS,
    FILE_FLAG_OPEN_REPARSE_POINT,
};

use super::Windows;
use super::files::file_facts;
use crate::checked::{CheckedPaths, Entry, EntryKind};
use crate::files::PrivateFiles as _;

impl CheckedPaths for Windows {
    fn open_file(path: &Path) -> io::Result<Option<(File, Metadata)>> {
        let file = OpenOptions::new()
            .read(true)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS)
            .open(path)?;
        let info = file_facts(&file)?;
        if info.dwFileAttributes & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DIRECTORY) != 0 {
            return Ok(None);
        }
        let meta = file.metadata()?;
        if !meta.is_file() {
            return Ok(None);
        }
        Ok(Some((file, meta)))
    }

    fn list(path: &Path, most: usize) -> io::Result<(Vec<Entry>, usize)> {
        let mut entries = Vec::with_capacity(most.min(1024));
        let mut found = 0_usize;
        for entry in fs::read_dir(path)? {
            let Ok(entry) = entry else { continue };
            found = found.saturating_add(1);
            if entries.len() < most
                && let Ok(meta) = entry.metadata()
            {
                let modified = (meta.modified().ok())
                    .and_then(|at| at.duration_since(UNIX_EPOCH).ok())
                    .unwrap_or(Duration::ZERO);
                entries.push(Entry {
                    name: entry.file_name(),
                    kind: EntryKind::of(&meta),
                    len: meta.len(),
                    modified,
                });
            }
        }
        Ok((entries, found))
    }

    fn new_file(path: &Path, access: Self::Access) -> io::Result<File> {
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        let file = options.open(path)?;
        if access {
            Self::set_access(&file, access)?;
        }
        Ok(file)
    }

    fn new_folder(path: &Path) -> io::Result<()> {
        fs::create_dir(path)
    }

    fn read_link(path: &Path) -> io::Result<PathBuf> {
        fs::read_link(path)
    }

    fn new_link(target: &Path, at: &Path, root: &Path, limit: u64) -> io::Result<u64> {
        Self::link_inside(target, at, root, limit)
    }

    fn move_over(from: &Path, to: &Path) -> io::Result<()> {
        fs::rename(from, to)
    }

    fn move_new(from: &Path, to: &Path) -> io::Result<()> {
        super::moves::move_new(from, to)
    }

    fn remove_file(path: &Path) -> io::Result<()> {
        // A link made as a folder's (a junction, a folder's symbolic link) is a folder's entry.
        let found = fs::symlink_metadata(path)?;
        if found.is_symlink() && found.file_attributes() & FILE_ATTRIBUTE_DIRECTORY != 0 {
            fs::remove_dir(path)
        } else {
            fs::remove_file(path)
        }
    }

    fn remove_folder(path: &Path) -> io::Result<()> {
        fs::remove_dir(path)
    }

    fn remove_all(path: &Path) -> io::Result<()> {
        fs::remove_dir_all(path)
    }
}
