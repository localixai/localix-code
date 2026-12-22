//! The app's own hand inside a server's system. The programs of a server own every name in it and
//! may put a link where the app expects a folder or a file; under proot such a link points into
//! the system, but the app works on the same files from outside, where it points at the phone's.
//! So each fixed name the app reads, writes, copies, renames or removes there is reached from the
//! root one folder at a time with no link followed, and a file is read only when it is a regular
//! one. A linked folder, or a link where a file is read, is an error that names the path; a name
//! the app writes replaces whatever file or link stood there and is made new.

use std::ffi::OsStr;
use std::fs::{File, Permissions};
use std::io::{self, Read as _, Write as _};
use std::os::fd::OwnedFd;
use std::os::unix::ffi::OsStrExt as _;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Component, Path, PathBuf};

use rustix::fs::{AtFlags, Dir, Mode, OFlags};
use rustix::io::Errno;

/// A system's root, opened: every name below is relative to it and stays inside it.
#[derive(Debug)]
pub struct Inside {
    root: OwnedFd,
}

impl Inside {
    /// The system at `root`.
    pub fn open(root: &Path) -> io::Result<Self> {
        let flags = OFlags::RDONLY | OFlags::DIRECTORY | OFlags::CLOEXEC;
        let root = rustix::fs::open(root, flags, Mode::empty())
            .map_err(|error| told(root, error.into()))?;
        Ok(Self { root })
    }

    /// Makes the folder `name` and those above it, where they are missing.
    pub fn make_folders(&self, name: &str) -> io::Result<()> {
        self.folder(Path::new(name), true).map(drop)
    }

    /// The regular file `name`, opened to be read.
    pub fn file(&self, name: &str) -> io::Result<File> {
        let path = Path::new(name);
        let (folder, last) = self.parent(path)?;
        // A pipe put there must not hold the app until somebody writes to it.
        let flags = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC;
        let file = match rustix::fs::openat(&folder, last, flags, Mode::empty()) {
            Ok(file) => File::from(file),
            Err(Errno::LOOP) => return Err(refused(path, "is a link")),
            Err(error) => return Err(told(path, error.into())),
        };
        if file.metadata()?.is_file() {
            Ok(file)
        } else {
            Err(refused(path, "is not a regular file"))
        }
    }

    /// The text of the regular file `name`.
    pub fn read(&self, name: &str) -> io::Result<String> {
        let mut text = String::new();
        self.file(name)?.read_to_string(&mut text)?;
        Ok(text)
    }

    /// A new, empty file `name`, in place of the file or link there.
    pub fn create(&self, name: &str) -> io::Result<File> {
        let path = Path::new(name);
        let (folder, last) = self.parent(path)?;
        self.remove(name)?;
        let flags = OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::NOFOLLOW;
        rustix::fs::openat(
            &folder,
            last,
            flags | OFlags::CLOEXEC,
            Mode::from_raw_mode(0o666),
        )
        .map(File::from)
        .map_err(|error| told(path, error.into()))
    }

    /// Writes `bytes` as a new file `name`, in place of the file or link there.
    pub fn replace(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        self.create(name)?.write_all(bytes)
    }

    /// Copies the regular file `from` as a new file `to`, its permission bits kept.
    pub fn copy(&self, from: &str, to: &str) -> io::Result<()> {
        let mut source = self.file(from)?;
        let mode = source.metadata()?.permissions().mode() & 0o7777;
        let mut copy = self.create(to)?;
        io::copy(&mut source, &mut copy)?;
        copy.set_permissions(Permissions::from_mode(mode))
    }

    /// Gives the regular file `from` the name `to`, in place of the file or link there.
    pub fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        self.file(from)?;
        let (old, was) = self.parent(Path::new(from))?;
        let (new, is) = self.parent(Path::new(to))?;
        rustix::fs::renameat(&old, was, &new, is).map_err(|error| told(Path::new(to), error.into()))
    }

    /// Makes `name` a link to `target`, in place of the file or link there.
    pub fn link(&self, target: &str, name: &str) -> io::Result<()> {
        let path = Path::new(name);
        let (folder, last) = self.parent(path)?;
        self.remove(name)?;
        rustix::fs::symlinkat(target, &folder, last).map_err(|error| told(path, error.into()))
    }

    /// Removes the file or link `name`; one that is not there is no error.
    pub fn remove(&self, name: &str) -> io::Result<()> {
        let path = Path::new(name);
        let (folder, last) = self.parent(path)?;
        match rustix::fs::unlinkat(&folder, last, AtFlags::empty()) {
            Ok(()) | Err(Errno::NOENT) => Ok(()),
            Err(error) => Err(told(path, error.into())),
        }
    }

    /// The names the folder `name` holds; one that is not text is passed over.
    pub fn names(&self, name: &str) -> io::Result<Vec<String>> {
        let mut names = Vec::new();
        for entry in Dir::new(self.folder(Path::new(name), false)?)? {
            if let Ok(name) = entry?.file_name().to_str() {
                names.push(name.to_owned());
            }
        }
        names.retain(|name| name != "." && name != "..");
        Ok(names)
    }

    /// The folder `name` stands in, and its last part.
    fn parent<'a>(&self, name: &'a Path) -> io::Result<(OwnedFd, &'a OsStr)> {
        let (Some(folder), Some(last)) = (name.parent(), name.file_name()) else {
            return Err(refused(name, "names no file"));
        };
        Ok((self.folder(folder, false)?, last))
    }

    /// Opens the folder `name` from the root, one part at a time, making the missing ones on `make`.
    fn folder(&self, name: &Path, make: bool) -> io::Result<OwnedFd> {
        let flags = OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC;
        let mut at = self.root.try_clone()?;
        let mut walked = PathBuf::new();
        for part in name.components() {
            let Component::Normal(part) = part else {
                return Err(refused(name, "leaves the folder"));
            };
            walked.push(part);
            if make {
                match rustix::fs::mkdirat(&at, part, Mode::from_raw_mode(0o777)) {
                    Ok(()) | Err(Errno::EXIST) => {}
                    Err(error) => return Err(told(&walked, error.into())),
                }
            }
            at = match rustix::fs::openat(&at, part, flags, Mode::empty()) {
                Ok(next) => next,
                Err(Errno::LOOP | Errno::NOTDIR) => {
                    return Err(refused(&walked, "is a link or a file, not a folder"));
                }
                Err(error) => return Err(told(&walked, error.into())),
            };
        }
        Ok(at)
    }
}

/// Makes `path` a real folder of the app's own, in place of a link or a file put at its name.
///
/// A folder bound into a system is reached by the system's programs under its other name, and they
/// may take it away and leave a link in its place, which proot would then follow.
pub fn own_folder(path: &Path) -> io::Result<()> {
    if std::fs::symlink_metadata(path).is_ok_and(|meta| !meta.is_dir()) {
        std::fs::remove_file(path)?;
    }
    std::fs::create_dir_all(path)?;
    std::fs::set_permissions(path, Permissions::from_mode(0o700))
}

/// The path as a program in the system names it.
fn named(path: &Path) -> String {
    let path = String::from_utf8_lossy(path.as_os_str().as_bytes());
    format!("/{}", path.trim_start_matches('/'))
}

fn told(path: &Path, error: io::Error) -> io::Error {
    io::Error::new(error.kind(), format!("{}: {error}", named(path)))
}

fn refused(path: &Path, why: &str) -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        format!("{} {why} in this server", named(path)),
    )
}

#[cfg(test)]
#[path = "inside_tests.rs"]
mod tests;
