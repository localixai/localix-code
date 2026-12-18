//! A build's archive read and written by the daemon itself, member by member (S6): [`members`]
//! lists every member's name, kind, size and link target without writing anything, for the
//! registry's checks to decide from; [`unpack`] then writes them under a folder, never through a
//! link. Every folder on a member's way is one the unpack made or found as a folder (never a
//! link), every file is made new, and the links are made last, once every other member is
//! written, so whatever an archive holds, nothing is written outside its folder. The tree on disk
//! is checked once more after (`builds::contained_in`). Synchronous: the shell runs these off the
//! async threads.

mod read;

use std::fs::{self, OpenOptions};
use std::io::{self, Read};
use std::path::{Component, Path, PathBuf};

use localixd_contracts::archive::{Member, MemberKind};
use localixd_os::{Native, PrivateFiles as _};

use crate::builds::Unpacked;
use read::{Next, walk};

/// How a build is packed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Packing {
    /// A tar, plain, gzip- or bzip2-compressed.
    Tar,
    /// A zip, its members stored or deflated.
    Zip,
}

/// What one pass over an archive may take (S6).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Bounds {
    /// Members.
    pub entries: usize,
    /// Bytes unpacked.
    pub bytes: u64,
}

/// Every member of the archive at `file`, in order, nothing written. The listing stops at the
/// first member past `bounds` (one past the count, or the one whose size passes the bytes), so
/// a listing longer than its bounds is read no further than that and refused from it.
///
/// # Errors
/// [`Unpacked::Unreadable`] when the archive cannot be read; [`Unpacked::Io`].
pub fn members(packing: Packing, file: &Path, bounds: Bounds) -> Result<Vec<Member>, Unpacked> {
    let (mut listed, mut total) = (Vec::new(), 0u64);
    walk(packing, file, bounds, &mut |member, _mode, _bytes| {
        if let MemberKind::File { bytes } = member.kind {
            total = total.saturating_add(bytes);
        }
        listed.push(member);
        let past = listed.len() > bounds.entries || total > bounds.bytes;
        Ok(if past { Next::Stop } else { Next::More })
    })?;
    Ok(listed)
}

/// `name`'s parts as a path under the archive's folder: `.` and empty parts dropped, either
/// separator; `None` for a name that is absolute, contains drive/NUL parts (`./C:/evil`), or
/// climbs with `..`.
fn inside(name: &str) -> Option<Vec<&str>> {
    if name.starts_with(['/', '\\']) || name.contains('\0') {
        return None;
    }
    let parts: Vec<&str> = name
        .split(['/', '\\'])
        .filter(|part| !part.is_empty() && *part != ".")
        .collect();
    for part in &parts {
        if *part == ".." || part.contains(':') {
            return None;
        }
        let mut components = Path::new(part).components();
        match (components.next(), components.next()) {
            (Some(Component::Normal(_)), None) => {}
            _ => return None,
        }
    }
    Some(parts)
}

/// Makes each folder of `parts` under `root` that is not there; one there must be a folder, not
/// a link to one. The path of the last.
fn folders(root: &Path, parts: &[&str], name: &str) -> Result<PathBuf, Unpacked> {
    let mut at = root.to_owned();
    for part in parts {
        at.push(part);
        match fs::symlink_metadata(&at) {
            Ok(found) if found.is_dir() && !found.is_symlink() => {}
            Ok(_) => return Err(Unpacked::Through(name.to_owned())),
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                fs::create_dir(&at).map_err(|source| Unpacked::Io {
                    path: at.clone(),
                    source,
                })?;
            }
            Err(source) => return Err(Unpacked::Io { path: at, source }),
        }
    }
    Ok(at)
}

/// Removes a newly created destination file when dropped unless kept.
struct RemoveOnDrop<'a> {
    path: &'a Path,
    keep: bool,
}

impl Drop for RemoveOnDrop<'_> {
    fn drop(&mut self) {
        if !self.keep {
            let _removed = fs::remove_file(self.path);
        }
    }
}

/// Writes `bytes` to a new file at `path` (a file of the archive's there before is replaced; a
/// link or a folder is refused), no more than `room` bytes; the bytes written. Removes a partial
/// destination file if writing fails or exceeds `room`.
fn file(
    path: &Path,
    bytes: &mut dyn Read,
    room: u64,
    limit: u64,
    name: &str,
) -> Result<u64, Unpacked> {
    let io = |source| Unpacked::Io {
        path: path.to_owned(),
        source,
    };
    match fs::symlink_metadata(path) {
        Ok(found) if found.is_file() => fs::remove_file(path).map_err(io)?,
        Ok(_) => return Err(Unpacked::Through(name.to_owned())),
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(source) => return Err(io(source)),
    }
    let made = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(io)?;
    let mut guard = RemoveOnDrop { path, keep: false };
    let mut made = made;
    let wrote = io::copy(&mut bytes.take(room.saturating_add(1)), &mut made).map_err(io)?;
    drop(made);
    if wrote > room {
        return Err(Unpacked::TooLarge(limit));
    }
    guard.keep = true;
    Ok(wrote)
}

/// Unpacks the archive at `file` into the folder `out`, which holds nothing yet: files and
/// folders first, in order, a file marked a program when its mode lets anyone run it; then the
/// links. Refuses, leaving what was written for the caller to remove, a member outside, a hard
/// link or a member that is not a file, a folder or a link, a member through a link, and more
/// than `bounds`.
///
/// # Errors
/// [`Unpacked`] saying which.
pub fn unpack(
    packing: Packing,
    archive: &Path,
    out: &Path,
    bounds: Bounds,
) -> Result<(), Unpacked> {
    let (mut count, mut total) = (0usize, 0u64);
    let mut links: Vec<(String, String)> = Vec::new();
    walk(packing, archive, bounds, &mut |member, mode, bytes| {
        count += 1;
        if count > bounds.entries {
            return Err(Unpacked::TooMany(bounds.entries));
        }
        let parts = inside(&member.name).ok_or_else(|| Unpacked::Outside(member.name.clone()))?;
        let (parent, last) = match parts.split_last() {
            Some((last, parent)) => (parent, Some(*last)),
            None => (&parts[..], None),
        };
        match (member.kind, last) {
            (MemberKind::Folder, _) => drop(folders(out, &parts, &member.name)?),
            (MemberKind::File { .. }, Some(last)) => {
                let path = folders(out, parent, &member.name)?.join(last);
                let room = bounds.bytes.saturating_sub(total);
                total = total.saturating_add(file(&path, bytes, room, bounds.bytes, &member.name)?);
                if mode & 0o111 != 0 {
                    Native::mark_executable(&path)
                        .map_err(|source| Unpacked::Io { path, source })?;
                }
            }
            (MemberKind::Link { target }, Some(_)) => links.push((member.name, target)),
            (MemberKind::HardLink { .. }, _) => return Err(Unpacked::HardLink(member.name)),
            (MemberKind::Other, _) => return Err(Unpacked::NotAMember(member.name)),
            (MemberKind::File { .. } | MemberKind::Link { .. }, None) => {
                return Err(Unpacked::Outside(member.name));
            }
        }
        Ok(Next::More)
    })?;
    for (name, target) in links {
        let parts = inside(&name).ok_or_else(|| Unpacked::Outside(name.clone()))?;
        let (last, parent) = parts
            .split_last()
            .ok_or_else(|| Unpacked::Outside(name.clone()))?;
        let at = folders(out, parent, &name)?.join(last);
        let room = bounds.bytes.saturating_sub(total);
        let made = Native::link_inside(Path::new(&target), &at, out, room).map_err(|source| {
            if source.kind() == io::ErrorKind::FileTooLarge {
                Unpacked::TooLarge(bounds.bytes)
            } else {
                Unpacked::Io {
                    path: at.clone(),
                    source,
                }
            }
        })?;
        total = total.saturating_add(made);
        if total > bounds.bytes {
            return Err(Unpacked::TooLarge(bounds.bytes));
        }
    }
    Ok(())
}
