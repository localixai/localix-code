//! The files calls that touch one entry (list, read, write, mkdir, rename, copy, delete): each is one
//! blocking call (run with [`blocking`], off the async threads under one deadline) that keeps its
//! path inside the root and out of the daemon's own folder by where it really leads ([`Place`],
//! S2), then reads or changes it with `localixd-fs` by the very path checked, no link on it
//! followed. An entry moved or deleted is named in its folder, which alone is resolved, so a link
//! is moved or deleted as a link and never followed.

use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::time::Duration;

use localixd_contracts::ext::files::{
    FILE_READ_BYTES, FilesListResult, FilesWriteResult, LIST_ENTRIES,
};
use localixd_contracts::wire::{Count, SafeInt};
use localixd_core::{FileRead, FilesDone, FilesFailure, ReadSlice};
use localixd_files::entries::{kept, order};
use localixd_files::paths::Resolved;
use localixd_files::read::{ReadFile, SNIFF_BYTES, answer, answer_slice};
use localixd_fs::{entries, tree, write};
use localixd_os::{Native, Places as _};

use super::failure::failed;
use super::place::Place;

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

/// A change's `work`, answered once it has really ended, its stop flag set past `deadline`
/// (`localixd_fs::to_end`).
///
/// # Errors
/// What `work` failed with; the machine's failure when its thread stopped.
pub async fn change<T, F>(deadline: Duration, work: F) -> Result<T, FilesFailure>
where
    T: Send + 'static,
    F: FnOnce(Arc<AtomicBool>) -> Result<T, FilesFailure> + Send + 'static,
{
    match localixd_fs::to_end(deadline, move |stop| Ok(work(stop))).await {
        Ok(done) => done,
        Err(error) => Err(failed(&error)),
    }
}

/// `files/list`: one folder's entries, folders first, at most `LIST_ENTRIES`.
///
/// # Errors
/// `outside`, `missing`, `not-a-folder` about `path`; the machine's failure.
pub fn list(place: &Place, path: &str) -> Result<FilesDone, FilesFailure> {
    let folder = place.resolve(path)?;
    let (mut entries, found) =
        tree::list(&folder.real, LIST_ENTRIES).map_err(|error| place.told(&[&folder], &error))?;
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
/// bytes alone, read in one bounded read. It stops early when `stop` becomes true.
///
/// # Errors
/// `outside`, `missing`, `not-a-file` about `path`; the machine's failure.
pub fn read(
    place: &Place,
    path: &str,
    read: FileRead,
    stop: &AtomicBool,
) -> Result<FilesDone, FilesFailure> {
    let file = place.file(path)?;
    let bytes = match read {
        FileRead::Whole { bytes } => bytes,
        FileRead::Slice(ReadSlice { offset, length }) => {
            return slice(place, &file, offset, length.get());
        }
    };
    let content = tree::read_until(&file.real, FILE_READ_BYTES, SNIFF_BYTES, stop)
        .map_err(|error| place.told(&[&file], &error))?;
    let read = ReadFile {
        size: content.size,
        hash: content.hash,
        bytes: content.bytes,
    };
    let answered = answer(read, content.modified, bytes)
        .map_err(|error| FilesFailure::Failed(error.to_string()))?;
    Ok(FilesDone::Read(Box::new(answered)))
}

/// A slice of `file` in `place`: at most `length` bytes from `offset`, in one bounded read.
fn slice(
    place: &Place,
    file: &Resolved,
    offset: u64,
    length: u64,
) -> Result<FilesDone, FilesFailure> {
    let read = tree::read_slice(&file.real, offset, length)
        .map_err(|error| place.told(&[file], &error))?;
    let answered = answer_slice(read.size, read.modified, read.bytes)
        .map_err(|error| FilesFailure::Failed(error.to_string()))?;
    Ok(FilesDone::Read(Box::new(answered)))
}

/// `files/write`: the file replaced whole with `bytes` (a write's text, or its data decoded),
/// atomically, if it is the version `base` names.
///
/// # Errors
/// `outside` (out of the root, or in a git folder), `conflict`, `not-a-file` about `path`; the
/// machine's failure.
pub fn write(
    place: &Place,
    path: &str,
    bytes: &[u8],
    base: Option<&str>,
) -> Result<FilesDone, FilesFailure> {
    let file = place.made(path, place.file(path)?)?;
    let written =
        write::replace(&file.real, bytes, base).map_err(|error| place.told(&[&file], &error))?;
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
/// `outside` (as [`write()`]'s), `exists` about `path`; `not-a-folder` about `path` or its folder; the machine's
/// failure.
pub fn mkdir(place: &Place, path: &str) -> Result<FilesDone, FilesFailure> {
    let folder = place.made(path, place.resolve(path)?)?;
    entries::make_folder(&folder.real).map_err(|error| place.told(&[&folder], &error))?;
    Ok(FilesDone::Changed)
}

/// `files/rename`: an entry moved inside the root, never over one there. Its refusals come in
/// this order: where it is, that it is there, where it goes, then the move's own.
///
/// # Errors
/// `outside` (a folder out of the root, an entry into itself, or `to` in a git folder), `missing`, `exists`,
/// `not-a-folder`, each about the path `entries::move_entry` names; the machine's failure.
pub fn rename(place: &Place, from: &str, to: &str) -> Result<FilesDone, FilesFailure> {
    let source = place.whole_entry(from)?;
    entries::entry(&source.real).map_err(|error| place.told(&[&source], &error))?;
    let target = place.made(to, place.entry(to)?)?;
    entries::move_entry(&source.real, &target.real)
        .map_err(|error| place.told(&[&target, &source], &error))?;
    Ok(FilesDone::Changed)
}

/// `files/copy`: an entry copied inside the root, never over one there, a folder with what it
/// holds and a link as a link. Its refusals come in rename's order. It stops early when `stop`
/// becomes true.
///
/// # Errors
/// `outside` (a folder out of the root, a folder into itself, or `to` in a git folder), `missing`, `exists`,
/// `not-a-folder`; the machine's failure.
pub fn copy(
    place: &Place,
    from: &str,
    to: &str,
    stop: &AtomicBool,
) -> Result<FilesDone, FilesFailure> {
    let source = place.whole_entry(from)?;
    entries::entry(&source.real).map_err(|error| place.told(&[&source], &error))?;
    let target = place.made(to, place.entry(to)?)?;
    entries::copy_entry_until(place.root(), &source.real, &target.real, stop)
        .map_err(|error| place.told(&[&target, &source], &error))?;
    Ok(FilesDone::Changed)
}

/// `files/delete`: an entry deleted for good, a folder with what it holds only when
/// `recursive`; with `trash`, moved to the person's trash instead, a folder whole.
///
/// # Errors
/// `outside` about its folder, `missing`, `not-empty` about `path`; the machine's failure.
pub fn delete(
    place: &Place,
    path: &str,
    recursive: bool,
    trash: bool,
) -> Result<FilesDone, FilesFailure> {
    let entry = place.whole_entry(path)?;
    let gone = if trash {
        entries::trash_entry(&entry.real, &Native::environment())
    } else {
        entries::remove_entry(&entry.real, recursive)
    };
    gone.map_err(|error| place.told(&[&entry], &error))?;
    Ok(FilesDone::Changed)
}
