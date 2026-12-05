//! Copies a prepared system into a server's folder: the folders and links first, then the files
//! on several threads at once, telling the bytes copied as each file lands.
//!
//! - Every file is a copy of its own. A server shares no file with the prepared system or another
//!   server: Android lets an app make no hard link in its own storage, and the system writes some
//!   files in place (the resolver, logs, apt's state), which a shared file would carry across.
//! - A symbolic link is kept as written, except one that points into the source by its absolute
//!   path on the phone (proot makes those when a program asks for a hard link): it is pointed at
//!   the same place in the copy. The phone names one folder two ways (`/data/user/0` is a link to
//!   `/data/data`), so the source is matched by the name given and by its real one.
//! - Files that are one file in the source (hard links, where a system allows them) are linked
//!   again in the copy, or copied when linking is refused.
//! - Permission bits are kept; folders stay writable by the app, as unpacking leaves them.
//! - Copying over a system already there replaces what the source holds and keeps the rest (a
//!   person's own files), so a repair copies again in place.

use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc;

/// What a tree holds, read before copying, so the progress knows the whole.
#[derive(Debug, Default)]
pub struct Survey {
    /// Folders, parents first, each with its permission bits.
    dirs: Vec<(PathBuf, u32)>,
    /// Symbolic links and what each points at.
    links: Vec<(PathBuf, PathBuf)>,
    /// Files and their sizes, each one once.
    files: Vec<(PathBuf, u64)>,
    /// Further names of a file already listed: the name, and the first one's.
    again: Vec<(PathBuf, PathBuf)>,
    /// The bytes of every file.
    pub bytes: u64,
}

/// Reads what the tree at `from` holds; devices, pipes and sockets are passed over.
pub fn survey(from: &Path) -> io::Result<Survey> {
    let mut survey = Survey::default();
    let mut seen: HashMap<(u64, u64), PathBuf> = HashMap::new();
    let mut stack = vec![PathBuf::new()];
    while let Some(rel) = stack.pop() {
        for entry in fs::read_dir(from.join(&rel))? {
            let entry = entry?;
            let path = rel.join(entry.file_name());
            let meta = entry.metadata()?;
            let kind = meta.file_type();
            if kind.is_dir() {
                survey.dirs.push((path.clone(), mode(&meta)));
                stack.push(path);
            } else if kind.is_symlink() {
                survey.links.push((path, fs::read_link(entry.path())?));
            } else if kind.is_file() {
                if let Some(first) = shared(&meta).and_then(|id| seen.get(&id)) {
                    survey.again.push((path, first.clone()));
                    continue;
                }
                if let Some(id) = shared(&meta) {
                    seen.insert(id, path.clone());
                }
                survey.bytes += meta.len();
                survey.files.push((path, meta.len()));
            }
        }
    }
    Ok(survey)
}

/// Where a link points once copied: a path into `from` by its absolute place is moved into `to`.
pub fn retarget(target: &Path, from: &Path, to: &Path) -> PathBuf {
    match target.strip_prefix(from) {
        Ok(rest) if target.is_absolute() => to.join(rest),
        _ => target.to_path_buf(),
    }
}

/// Points the links of the system at `root` that lead into a prepared system on the shelf `bases`
/// (`<bases>/<key>/r/...`, by either of the phone's names for it) at the same place in `root`: a
/// server copied before the copy matched both names kept them, and the prepared system may be
/// gone. Says how many it moved; links of any other kind stay as written.
pub fn relink(root: &Path, bases: &Path) -> io::Result<usize> {
    let shelves = [bases.to_path_buf(), fs::canonicalize(bases)?];
    let real = fs::canonicalize(root)?;
    let mut moved = 0;
    for (rel, target) in survey(root)?.links {
        let Some(rest) = shelves
            .iter()
            .find_map(|shelf| target.strip_prefix(shelf).ok())
        else {
            continue;
        };
        let mut parts = rest.components();
        let (Some(_key), Some(r)) = (parts.next(), parts.next()) else {
            continue;
        };
        if !target.is_absolute() || r.as_os_str() != "r" {
            continue;
        }
        let at = root.join(&rel);
        fs::remove_file(&at)?;
        std::os::unix::fs::symlink(real.join(parts.as_path()), &at)
            .map_err(|error| named(&at, error))?;
        moved += 1;
    }
    Ok(moved)
}

/// Copies what `survey` found under `from` into `to` on `threads` threads, telling the bytes
/// copied so far after each file. A failure names the file.
pub fn copy(
    from: &Path,
    to: &Path,
    survey: &Survey,
    threads: usize,
    told: &mut dyn FnMut(u64),
) -> io::Result<()> {
    fs::create_dir_all(to)?;
    let real = (fs::canonicalize(from)?, fs::canonicalize(to)?);
    for (rel, bits) in &survey.dirs {
        let at = to.join(rel);
        if fs::symlink_metadata(&at).is_ok_and(|m| !m.is_dir()) {
            fs::remove_file(&at)?;
        }
        fs::create_dir_all(&at)?;
        set_mode(&at, bits | 0o700)?;
    }
    for (rel, target) in &survey.links {
        let at = to.join(rel);
        clear(&at)?;
        let moved = match retarget(target, &real.0, &real.1) {
            same if same == *target => retarget(target, from, to),
            moved => moved,
        };
        std::os::unix::fs::symlink(moved, &at).map_err(|error| named(&at, error))?;
    }
    files(from, to, survey, threads.max(1), told)?;
    for (rel, first) in &survey.again {
        let at = to.join(rel);
        clear(&at)?;
        if fs::hard_link(to.join(first), &at).is_err() {
            fs::copy(from.join(rel), &at).map_err(|error| named(&at, error))?;
        }
    }
    Ok(())
}

/// The files, shared out among the threads; the bytes come back over a channel as each lands.
fn files(
    from: &Path,
    to: &Path,
    survey: &Survey,
    threads: usize,
    told: &mut dyn FnMut(u64),
) -> io::Result<()> {
    let next = AtomicUsize::new(0);
    let (landed, landing) = mpsc::channel::<io::Result<u64>>();
    std::thread::scope(|scope| {
        for _ in 0..threads {
            let landed = landed.clone();
            let next = &next;
            scope.spawn(move || {
                while let Some((rel, size)) = survey.files.get(next.fetch_add(1, Ordering::Relaxed))
                {
                    let at = to.join(rel);
                    let copied = clear(&at)
                        .and_then(|()| fs::copy(from.join(rel), &at))
                        .map(|_| *size)
                        .map_err(|error| named(&at, error));
                    let failed = copied.is_err();
                    if landed.send(copied).is_err() || failed {
                        next.store(usize::MAX / 2, Ordering::Relaxed);
                        return;
                    }
                }
            });
        }
        drop(landed);
        let mut bytes = 0;
        for copied in landing {
            bytes += copied?;
            told(bytes);
        }
        Ok(())
    })
}

/// Takes away what is at `path` so a copy can take its place: a file (even a read-only one) or a
/// link, or a folder where the source has none.
fn clear(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() => super::servers::remove_tree(path),
        Ok(_) => fs::remove_file(path),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

fn named(path: &Path, error: io::Error) -> io::Error {
    io::Error::new(error.kind(), format!("{}: {error}", path.display()))
}

fn mode(meta: &fs::Metadata) -> u32 {
    use std::os::unix::fs::PermissionsExt;
    meta.permissions().mode() & 0o7777
}

/// A file's identity when it has other names.
fn shared(meta: &fs::Metadata) -> Option<(u64, u64)> {
    use std::os::unix::fs::MetadataExt;
    (meta.nlink() > 1).then(|| (meta.dev(), meta.ino()))
}

fn set_mode(path: &Path, bits: u32) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(bits))
}

#[cfg(test)]
#[path = "copy_tests.rs"]
mod tests;
