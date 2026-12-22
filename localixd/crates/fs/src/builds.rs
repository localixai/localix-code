//! The folders `localixd harness add` unpacks a build into: a fresh private folder to work in,
//! the unpacked tree checked to hold nothing
//! outside it (a link, written or resolved, or a hard link) and no more than its limit in bytes,
//! the command found inside it, and the finished folder moved into place. Every check is of the
//! files as they are on disk after `archive::unpack` wrote them, a second line behind the checks
//! of the archive's listing. Synchronous: the shell runs these off the async threads.

use std::fs;
use std::io::Write as _;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use localixd_os::{Native, PrivateFiles as _};

/// Why an unpacked build is not taken.
#[derive(Debug, thiserror::Error)]
pub enum Unpacked {
    /// A link that points, or resolves, outside the folder.
    #[error("the archive holds a link out of its folder: {0}")]
    LinkOut(String),
    /// A hard link: it may be a file outside the folder under a new name.
    #[error("the archive holds a hard link: {0}")]
    HardLink(String),
    /// More bytes than the limit.
    #[error("the archive unpacks to more than {0} bytes")]
    TooLarge(u64),
    /// More members than the limit.
    #[error("the archive holds more than {0} entries")]
    TooMany(usize),
    /// A member's name that is absolute or climbs out.
    #[error("the archive holds {}, outside its folder", quoted(.0))]
    Outside(String),
    /// A member to be written under a link, or in a link's or a folder's place.
    #[error("the archive writes {} through a link", quoted(.0))]
    Through(String),
    /// A member that is not a file, a folder or a link (a device, a pipe, a sparse file).
    #[error("the archive holds {}, which is not a file, a folder or a link", quoted(.0))]
    NotAMember(String),
    /// The archive is not one this reads (damaged, or packed by a method it does not know).
    #[error("the archive cannot be read: {0}")]
    Unreadable(String),
    /// The command is not in it.
    #[error("its command {} is not in the archive", quoted(.0))]
    NotInArchive(String),
    /// The command resolves outside it.
    #[error("its command {} is outside its folder", quoted(.0))]
    CommandOutside(String),
    /// The command is not a file.
    #[error("its command {} is not a file", quoted(.0))]
    NotAFile(String),
    /// The system refused a read or a write.
    #[error("{}: {source}", .path.display())]
    Io {
        /// Where.
        path: PathBuf,
        /// What the system said.
        #[source]
        source: std::io::Error,
    },
}

/// `text` in double quotes, as `JSON.stringify` writes a plain name.
fn quoted(text: &str) -> String {
    format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\""))
}

fn io(path: &Path) -> impl Fn(std::io::Error) -> Unpacked + '_ {
    move |source| Unpacked::Io {
        path: path.to_owned(),
        source,
    }
}

/// `path` with `.` and `..` worked out, as Node's `resolve` leaves it (lexically, no link
/// followed), preserving any Windows drive/UNC prefix and root directory: `..` at the root, or
/// at a relative path's start, goes nowhere.
fn lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            Component::RootDir | Component::Prefix(_) | Component::Normal(_) => out.push(part),
        }
    }
    if out.as_os_str().is_empty() {
        PathBuf::from("/")
    } else {
        out
    }
}

/// A new private folder (0700) in `parent`, named `<prefix><unique>`, `parent` made first (0700).
///
/// # Errors
/// [`Unpacked::Io`] when either cannot be made.
pub fn fresh_folder(parent: &Path, prefix: &str) -> Result<PathBuf, Unpacked> {
    fs::create_dir_all(parent).map_err(io(parent))?;
    let seed = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_nanos());
    for attempt in 0u32..64 {
        let name = format!("{prefix}{:x}{:x}{attempt:x}", std::process::id(), seed);
        let path = parent.join(name);
        match Native::new_private_folder(&path) {
            Ok(()) => return Ok(path),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(source) => return Err(Unpacked::Io { path, source }),
        }
    }
    Err(Unpacked::Io {
        path: parent.to_owned(),
        source: std::io::Error::from(std::io::ErrorKind::AlreadyExists),
    })
}

/// Refuses when anything under `root`, followed through links, is outside it, a file is a hard
/// link, or the files hold more than `max_bytes`. A link is checked by where it points, written
/// and resolved, so a dangling one cannot point out either.
///
/// # Errors
/// [`Unpacked`] saying which.
pub fn contained_in(root: &Path, max_bytes: u64) -> Result<(), Unpacked> {
    let real = fs::canonicalize(root).map_err(io(root))?;
    let mut total = 0u64;
    let mut folders = vec![root.to_owned()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(&folder).map_err(io(&folder))? {
            let path = entry.map_err(io(&folder))?.path();
            let meta = fs::symlink_metadata(&path).map_err(io(&path))?;
            let shown = || {
                path.strip_prefix(root)
                    .unwrap_or(&path)
                    .display()
                    .to_string()
            };
            if meta.file_type().is_symlink() {
                let written = fs::read_link(&path).map_err(io(&path))?;
                let inside = path.strip_prefix(root).unwrap_or(&path);
                let target = lexical(&path.parent().unwrap_or(root).join(&written));
                let real_target =
                    lexical(&real.join(inside).parent().unwrap_or(&real).join(&written));
                // A dangling link: where it is written to point is checked against both `root` and `real`.
                let resolved =
                    fs::canonicalize(&path).unwrap_or_else(|_dangling| real_target.clone());
                if !target.starts_with(lexical(root))
                    || !real_target.starts_with(&real)
                    || !resolved.starts_with(&real)
                {
                    return Err(Unpacked::LinkOut(shown()));
                }
            } else if meta.is_dir() {
                folders.push(path);
            } else if Native::links(&path).map_err(io(&path))? > 1 {
                return Err(Unpacked::HardLink(shown()));
            } else {
                total = total.saturating_add(meta.len());
                if total > max_bytes {
                    return Err(Unpacked::TooLarge(max_bytes));
                }
            }
        }
    }
    Ok(())
}

/// The real path of `cmd` under `root`, which must be a file inside it; made a program others may
/// run (`localixd_os::PrivateFiles::mark_executable`: 0755 on Unix).
///
/// # Errors
/// [`Unpacked::NotInArchive`], [`Unpacked::CommandOutside`] or [`Unpacked::NotAFile`].
pub fn command_in(root: &Path, cmd: &str) -> Result<PathBuf, Unpacked> {
    let real = fs::canonicalize(root).map_err(io(root))?;
    let path = fs::canonicalize(lexical(&root.join(cmd)))
        .map_err(|_missing| Unpacked::NotInArchive(cmd.to_owned()))?;
    if !path.starts_with(&real) {
        return Err(Unpacked::CommandOutside(cmd.to_owned()));
    }
    let meta = fs::symlink_metadata(&path).map_err(io(&path))?;
    if !meta.is_file() {
        return Err(Unpacked::NotAFile(cmd.to_owned()));
    }
    Native::mark_executable(&path).map_err(io(&path))?;
    Ok(path)
}

/// `from` moved to `to`, whatever was at `to` removed first (the same version installed again).
///
/// # Errors
/// [`Unpacked::Io`] when either step fails.
pub fn put_in_place(from: &Path, to: &Path) -> Result<(), Unpacked> {
    match fs::remove_dir_all(to) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(source) => {
            return Err(Unpacked::Io {
                path: to.to_owned(),
                source,
            });
        }
    }
    fs::rename(from, to).map_err(io(to))
}

/// Removes `folder` and all it holds; one already gone is no failure.
pub fn remove_all(folder: &Path) {
    // What cannot be removed (a mount, a folder someone else made read-only) stays; nothing
    // the caller decides depends on it.
    let _gone = fs::remove_dir_all(folder);
}

/// Removes `folder` when it holds nothing.
pub fn remove_if_empty(folder: &Path) {
    if fs::read_dir(folder).is_ok_and(|mut entries| entries.next().is_none()) {
        let _gone = fs::remove_dir(folder);
    }
}

/// Replaces `path` whole with `bytes`: written beside it its owner's alone (0600 on Unix, S4),
/// then renamed over it, so a reader sees the old file or the new one, never half of one.
///
/// # Errors
/// [`Unpacked::Io`] when it cannot be written or renamed.
pub fn replace_private(path: &Path, bytes: &[u8]) -> Result<(), Unpacked> {
    let parent = path.parent().unwrap_or_else(|| Path::new("/"));
    let name = path
        .file_name()
        .map_or_else(String::new, |name| name.to_string_lossy().into_owned());
    let seed = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_nanos());
    let temporary = parent.join(format!("{name}.{:x}{seed:x}.tmp", std::process::id()));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    let written = Native::open_private(&mut options, &temporary)
        .and_then(|mut file| {
            file.write_all(bytes)?;
            file.sync_all()
        })
        .and_then(|()| fs::rename(&temporary, path));
    if written.is_err() {
        let _gone = fs::remove_file(&temporary);
    }
    written.map_err(io(path))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_path_never_climbs_past_its_root_or_its_start() {
        for (path, worked_out) in [
            ("/a/./b/../c", "/a/c"),
            ("/a/../../b", "/b"),
            ("/..", "/"),
            ("../../a/b", "a/b"),
            ("a/../../b", "b"),
            ("a/..", "/"),
            ("", "/"),
        ] {
            assert_eq!(lexical(Path::new(path)), Path::new(worked_out), "{path:?}");
        }
    }
}
