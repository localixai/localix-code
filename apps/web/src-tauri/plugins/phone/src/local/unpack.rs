//! Unpacks a `.tar.gz` into a folder of the app's storage, the way the system run under proot
//! needs it, and nothing outside that folder:
//!
//! - a path that is absolute, climbs with `..`, or passes through a link the archive made is
//!   refused, so no entry lands outside the folder;
//! - symbolic links are kept as written (an absolute one points inside the system once proot runs
//!   it, never followed here);
//! - a hard link becomes a copy of its file: Android lets an app make none in its own storage,
//!   and proot emulates the ones made later;
//! - devices and pipes are passed over (proot binds the phone's `/dev`);
//! - every folder and file stays readable and writable by the app, so the system can be repaired
//!   and removed.
//!
//! What was there is replaced, so unpacking again repairs a system and keeps the person's files.

use std::cell::Cell;
use std::collections::HashSet;
use std::fs;
use std::io::{self, Read};
use std::path::{Component, Path, PathBuf};
use std::rc::Rc;

use flate2::read::GzDecoder;
use tar::{Archive, EntryType};

/// How many entries were written.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Unpacked {
    /// Files, links and folders written.
    pub entries: u64,
}

/// The path an entry takes inside the folder, its first `strip` parts taken off, or `None` when it
/// is the stripped part itself (skipped). An absolute path or one with `..` is an error.
pub fn inside(path: &Path, strip: usize) -> io::Result<Option<PathBuf>> {
    let mut kept = PathBuf::new();
    let mut skipped = 0;
    for part in path.components() {
        match part {
            Component::Normal(_) if skipped < strip => skipped += 1,
            Component::Normal(name) => kept.push(name),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(refused(path, "leaves the folder"));
            }
        }
    }
    Ok((!kept.as_os_str().is_empty()).then_some(kept))
}

fn refused(path: &Path, why: &str) -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        format!("{} {why}", path.display()),
    )
}

/// A reader that counts the bytes read through it, for the progress of the compressed file.
struct Counted<R> {
    inner: R,
    read: Rc<Cell<u64>>,
}

impl<R: Read> Read for Counted<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = self.inner.read(buf)?;
        self.read.set(self.read.get() + n as u64);
        Ok(n)
    }
}

/// Unpacks the gzipped tar `from` into `into`, telling `seen` how many compressed bytes it has
/// read after each entry.
pub fn unpack(
    from: impl Read,
    into: &Path,
    strip: usize,
    seen: &mut dyn FnMut(u64),
) -> io::Result<Unpacked> {
    fs::create_dir_all(into)?;
    let read = Rc::new(Cell::new(0));
    let counted = Counted {
        inner: from,
        read: Rc::clone(&read),
    };
    let mut archive = Archive::new(GzDecoder::new(counted));
    let mut folders = Folders::new(into);
    let mut unpacked = Unpacked::default();
    for entry in archive.entries()? {
        let mut entry = entry?;
        let Some(path) = inside(&entry.path()?, strip)? else {
            continue;
        };
        let target = into.join(&path);
        folders.check(&path)?;
        let kind = entry.header().entry_type();
        let mode = entry.header().mode().unwrap_or(0o644);
        if write(&mut entry, kind, mode, &target, into, strip)? {
            unpacked.entries += 1;
        }
        seen(read.get());
    }
    Ok(unpacked)
}

/// Writes one entry at `target`; false when its kind is passed over.
fn write(
    entry: &mut tar::Entry<'_, impl Read>,
    kind: EntryType,
    mode: u32,
    target: &Path,
    into: &Path,
    strip: usize,
) -> io::Result<bool> {
    if kind.is_dir() {
        if fs::symlink_metadata(target).is_ok_and(|m| !m.is_dir()) {
            fs::remove_file(target)?;
        }
        fs::create_dir_all(target)?;
        set_mode(target, (mode & 0o777) | 0o700)?;
        return Ok(true);
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)?;
    }
    if kind.is_symlink() {
        let Some(link) = entry.link_name()? else {
            return Err(refused(target, "is a link to nothing"));
        };
        clear(target)?;
        symlink(&link, target)?;
        return Ok(true);
    }
    if kind.is_hard_link() {
        let Some(link) = entry.link_name()? else {
            return Err(refused(target, "is a link to nothing"));
        };
        let Some(source) = inside(&link, strip)? else {
            return Err(refused(&link, "is not a file of the archive"));
        };
        clear(target)?;
        fs::copy(into.join(source), target)?;
        return Ok(true);
    }
    if kind.is_file() || kind == EntryType::Continuous || kind == EntryType::GNUSparse {
        clear(target)?;
        let mut file = fs::File::create(target)?;
        io::copy(entry, &mut file)?;
        set_mode(target, (mode & 0o777) | 0o600)?;
        return Ok(true);
    }
    Ok(false)
}

/// Takes away what is at `path`, unless it is a folder (an entry never replaces one).
fn clear(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() => Err(refused(path, "is a folder already")),
        Ok(_) => fs::remove_file(path),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

#[cfg(unix)]
fn symlink(link: &Path, at: &Path) -> io::Result<()> {
    std::os::unix::fs::symlink(link, at)
}

#[cfg(unix)]
fn set_mode(path: &Path, mode: u32) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(mode))
}

/// The folders an entry's path passes through, each checked once to be a real folder (or not yet
/// made), never a link: a link the archive made could otherwise send a later entry outside.
struct Folders<'a> {
    root: &'a Path,
    real: HashSet<PathBuf>,
}

impl<'a> Folders<'a> {
    fn new(root: &'a Path) -> Self {
        Self {
            root,
            real: HashSet::new(),
        }
    }

    fn check(&mut self, path: &Path) -> io::Result<()> {
        let mut walked = PathBuf::new();
        let Some(parent) = path.parent() else {
            return Ok(());
        };
        for part in parent.components() {
            walked.push(part);
            if self.real.contains(&walked) {
                continue;
            }
            match fs::symlink_metadata(self.root.join(&walked)) {
                Ok(meta) if meta.file_type().is_symlink() => {
                    return Err(refused(path, "passes through a link"));
                }
                Ok(_) => {
                    self.real.insert(walked.clone());
                }
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => return Err(error),
            }
        }
        Ok(())
    }
}

#[cfg(test)]
#[path = "unpack_tests.rs"]
mod tests;
