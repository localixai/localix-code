//! The files calls that touch one entry (list, read, write, mkdir, rename, copy, delete): each is one
//! blocking call (run with [`blocking`], off the async threads under one deadline) that keeps its
//! path inside the root by where it really leads (`localixd-files`'s `resolve_inside` with
//! `localixd-fs`'s `real_or_nearest`, S2), then reads or changes it with `localixd-fs`. An entry
//! moved or deleted is named in its folder, which alone is resolved, so a link is moved or
//! deleted as a link and never followed.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::time::Duration;

use localixd_contracts::ext::files::{
    FILE_READ_BYTES, FilesErrorKind, FilesListResult, FilesWriteResult, LIST_ENTRIES,
};
use localixd_contracts::wire::{Count, SafeInt};
use localixd_core::{FileRead, FilesDone, FilesFailure, ReadSlice};
use localixd_files::entries::{kept, order};
use localixd_files::paths::{folder_of, inside, is_entry_name, resolve_inside};
use localixd_files::read::{ReadFile, SNIFF_BYTES, answer, answer_slice};
use localixd_fs::{entries, tree, write};
use localixd_os::{Native, Places as _};

use super::failure::{failed, refused, told, unresolved};

/// `work` run off the async threads, given up on after `deadline` (`localixd_fs::bounded`).
///
/// # Errors
/// What `work` failed with; the machine's failure when it was late or stopped.
pub async fn blocking<T, F>(deadline: Duration, work: F) -> Result<T, FilesFailure>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, FilesFailure> + Send + 'static,
{
    match localixd_fs::bounded(deadline, move || Ok(work())).await {
        Ok(done) => done,
        Err(error) => Err(failed(&error)),
    }
}

/// Like [`blocking`], passing a stop flag set when `deadline` fires or the caller cancels.
///
/// # Errors
/// What `work` failed with; the machine's failure when it was late or stopped.
pub async fn blocking_stop<T, F>(deadline: Duration, work: F) -> Result<T, FilesFailure>
where
    T: Send + 'static,
    F: FnOnce(Arc<AtomicBool>) -> Result<T, FilesFailure> + Send + 'static,
{
    match localixd_fs::bounded_stop(deadline, move |stop| Ok(work(stop))).await {
        Ok(done) => done,
        Err(error) => Err(failed(&error)),
    }
}

/// The absolute path of `path` inside `root`, refused as `outside` when it would leave it.
///
/// # Errors
/// `outside`, or `not-a-folder` when a file stands on the way, about `path`.
pub fn resolve(root: &Path, path: &str) -> Result<PathBuf, FilesFailure> {
    resolve_inside(root, path, tree::real_or_nearest).map_err(|refusal| unresolved(path, refusal))
}

/// An entry by its name in its folder, the folder resolved inside the root (`entryInside`): a
/// refusal is about the folder.
fn entry_inside(root: &Path, path: &str) -> Result<PathBuf, FilesFailure> {
    let folder = folder_of(path);
    let name = path.rsplit_once('/').map_or(path, |(_, name)| name);
    if !is_entry_name(name) {
        return Err(refused(FilesErrorKind::Outside, path));
    }
    let joined = resolve(root, folder)?.join(name);
    if !inside(&joined, root) {
        return Err(refused(FilesErrorKind::Outside, path));
    }
    Ok(joined)
}

/// `files/list`: one folder's entries, folders first, at most `LIST_ENTRIES`.
///
/// # Errors
/// `outside`, `missing`, `not-a-folder` about `path`; the machine's failure.
pub fn list(root: &str, path: &str) -> Result<FilesDone, FilesFailure> {
    let root = Path::new(root);
    let folder = resolve(root, path)?;
    let (mut entries, found) =
        tree::list(&folder, LIST_ENTRIES).map_err(|error| told(root, &error))?;
    order(&mut entries);
    let (listed, truncated) = kept(found);
    let more = truncated
        .then(|| Count::new(u64::try_from(found.saturating_sub(listed)).unwrap_or(u64::MAX)).ok())
        .flatten();
    Ok(FilesDone::Listed(FilesListResult {
        entries,
        truncated,
        more,
        meta: None,
    }))
}

/// `files/read`: a file's size, time, hash, and its text when it is text and small enough; with
/// `bytes`, its bytes too while it is small enough; with `slice`, its size, time and that slice's
/// bytes alone, read in one bounded read.
///
/// # Errors
/// `outside`, `missing`, `not-a-file` about `path`; the machine's failure.
pub fn read(root: &str, path: &str, read: FileRead) -> Result<FilesDone, FilesFailure> {
    read_until(root, path, read, &AtomicBool::new(false))
}

/// Like [`read`], stopping early when `stop` becomes true.
///
/// # Errors
/// `outside`, `missing`, `not-a-file` about `path`; the machine's failure.
pub fn read_until(
    root: &str,
    path: &str,
    read: FileRead,
    stop: &AtomicBool,
) -> Result<FilesDone, FilesFailure> {
    let root = Path::new(root);
    let file = resolve(root, path)?;
    let bytes = match read {
        FileRead::Whole { bytes } => bytes,
        FileRead::Slice(ReadSlice { offset, length }) => {
            return slice(root, &file, offset, length.get());
        }
    };
    let content = tree::read_until(&file, FILE_READ_BYTES, SNIFF_BYTES, stop)
        .map_err(|error| told(root, &error))?;
    let read = ReadFile {
        size: content.size,
        hash: content.hash,
        bytes: content.bytes,
    };
    let answered = answer(read, content.modified, bytes)
        .map_err(|error| FilesFailure::Failed(error.to_string()))?;
    Ok(FilesDone::Read(Box::new(answered)))
}

/// A slice of `file` under `root`: at most `length` bytes from `offset`, in one bounded read.
fn slice(root: &Path, file: &Path, offset: u64, length: u64) -> Result<FilesDone, FilesFailure> {
    let read = tree::read_slice(file, offset, length).map_err(|error| told(root, &error))?;
    let answered = answer_slice(read.size, read.modified, read.bytes)
        .map_err(|error| FilesFailure::Failed(error.to_string()))?;
    Ok(FilesDone::Read(Box::new(answered)))
}

/// `files/write`: the file replaced whole with `bytes` (a write's text, or its data decoded),
/// atomically, if it is the version `base` names.
///
/// # Errors
/// `outside`, `conflict`, `not-a-file` about `path`; the machine's failure.
pub fn write(
    root: &str,
    path: &str,
    bytes: &[u8],
    base: Option<&str>,
) -> Result<FilesDone, FilesFailure> {
    let root = Path::new(root);
    let file = resolve(root, path)?;
    let written = write::replace(&file, bytes, base).map_err(|error| told(root, &error))?;
    let size = i64::try_from(written.size)
        .ok()
        .and_then(|size| SafeInt::try_from(size).ok())
        .ok_or_else(|| FilesFailure::Failed("a size the wire cannot hold".to_owned()))?;
    Ok(FilesDone::Written(FilesWriteResult {
        hash: written.hash,
        size,
        meta: None,
    }))
}

/// `files/mkdir`: a folder and the folders above it.
///
/// # Errors
/// `outside`, `exists` about `path`; `not-a-folder` about `path` or its folder; the machine's
/// failure.
pub fn mkdir(root: &str, path: &str) -> Result<FilesDone, FilesFailure> {
    let root = Path::new(root);
    let folder = resolve(root, path)?;
    entries::make_folder(&folder).map_err(|error| told(root, &error))?;
    Ok(FilesDone::Changed)
}

/// `files/rename`: an entry moved inside the root, never over one there. Its refusals come in
/// this order: where it is, that it is there, where it goes, then the move's own.
///
/// # Errors
/// `outside` (a folder out of the root, or an entry into itself), `missing`, `exists`,
/// `not-a-folder`, each about the path `moveEntry` names; the machine's failure.
pub fn rename(root: &str, from: &str, to: &str) -> Result<FilesDone, FilesFailure> {
    let root = Path::new(root);
    let source = entry_inside(root, from)?;
    entries::entry(&source).map_err(|error| told(root, &error))?;
    let target = entry_inside(root, to)?;
    entries::move_entry(&source, &target).map_err(|error| told(root, &error))?;
    Ok(FilesDone::Changed)
}

/// `files/copy`: an entry copied inside the root, never over one there, a folder with what it
/// holds and a link as a link. Its refusals come in rename's order.
///
/// # Errors
/// `outside` (a folder out of the root, or a folder into itself), `missing`, `exists`,
/// `not-a-folder`; the machine's failure.
pub fn copy(root: &str, from: &str, to: &str) -> Result<FilesDone, FilesFailure> {
    copy_until(root, from, to, &AtomicBool::new(false))
}

/// Like [`copy`], stopping early when `stop` becomes true.
///
/// # Errors
/// `outside` (a folder out of the root, or a folder into itself), `missing`, `exists`,
/// `not-a-folder`; the machine's failure.
pub fn copy_until(
    root: &str,
    from: &str,
    to: &str,
    stop: &AtomicBool,
) -> Result<FilesDone, FilesFailure> {
    let root = Path::new(root);
    let source = entry_inside(root, from)?;
    entries::entry(&source).map_err(|error| told(root, &error))?;
    let target = entry_inside(root, to)?;
    entries::copy_entry_until(root, &source, &target, stop).map_err(|error| told(root, &error))?;
    Ok(FilesDone::Changed)
}

/// `files/delete`: an entry deleted for good, a folder with what it holds only when
/// `recursive`; with `trash`, moved to the person's trash instead, a folder whole.
///
/// # Errors
/// `outside` about its folder, `missing`, `not-empty` about `path`; the machine's failure.
pub fn delete(
    root: &str,
    path: &str,
    recursive: bool,
    trash: bool,
) -> Result<FilesDone, FilesFailure> {
    let root = Path::new(root);
    let entry = entry_inside(root, path)?;
    let gone = if trash {
        entries::trash_entry(&entry, &Native::environment())
    } else {
        entries::remove_entry(&entry, recursive)
    };
    gone.map_err(|error| told(root, &error))?;
    Ok(FilesDone::Changed)
}

#[cfg(test)]
mod tests {
    use super::entry_inside;
    use localixd_contracts::ext::files::FilesErrorKind;
    use localixd_core::FilesFailure;
    use localixd_os::{Native, Places as _};

    #[test]
    fn entry_inside_refuses_drive_prefix_and_traversals() {
        let dir = tempfile::tempdir().unwrap();
        let root = Native::real(dir.path()).unwrap();
        for bad in ["C:secret", "sub/D:secret", "..", ".", "a\\b", ""] {
            let err = entry_inside(&root, bad).unwrap_err();
            assert!(
                matches!(
                    err,
                    FilesFailure::Refused {
                        kind: FilesErrorKind::Outside,
                        ..
                    }
                ),
                "{bad}: {err:?}"
            );
        }
        let ok = entry_inside(&root, "2026-12-17T12:00:00.log").unwrap();
        assert_eq!(ok, root.join("2026-12-17T12:00:00.log"));
    }
}
