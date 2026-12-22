//! Paths kept inside a root (the daemon's S2): by their segments, and
//! by where they really lead once links are followed. The second needs the machine, so it is a
//! function the caller passes (`localixd-fs`'s `real_or_nearest`, run off the async threads); the
//! decision stays here.

use std::path::{Component, Path, PathBuf};

use localixd_contracts::access::PathFlavor;
use localixd_contracts::ext::files::FilesErrorKind;

/// Why a path was not resolved inside its root.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum Refused<E> {
    /// A refusal the client is told as `kind` (`outside`, `not-a-folder`, ...).
    #[error("refused as {0:?}")]
    Kind(FilesErrorKind),
    /// The machine could not say where the path leads.
    #[error("the path's real place could not be read")]
    Read(#[source] E),
}

/// Whether `path` is `root` or under it, compared by whole components (`/r2` is not under `/r`)
/// and with no `..` left after the root.
#[must_use]
pub fn inside(path: &Path, root: &Path) -> bool {
    path.strip_prefix(root).is_ok_and(|rest| {
        rest.components()
            .all(|part| matches!(part, Component::Normal(_)))
    })
}

/// Whether `part` begins with an ASCII Windows drive prefix such as `C:` or `c:foo`.
fn is_drive_prefix(part: &str) -> bool {
    let bytes = part.as_bytes();
    bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

/// Whether `name` is one plain entry segment: no path separators, NUL, or Windows drive prefix,
/// and parsed as a single [`Component::Normal`].
#[must_use]
pub fn is_entry_name(name: &str) -> bool {
    if name.contains(['/', '\\', '\0']) || is_drive_prefix(name) {
        return false;
    }
    let mut parts = Path::new(name).components();
    matches!(parts.next(), Some(Component::Normal(_))) && parts.next().is_none()
}

/// What a folder holds that makes it git's, whatever its name: a repository's own (one that
/// worktrees share needs no `HEAD` for git to use it), and a worktree's own.
const GIT_FOLDERS: [[&str; 2]; 2] = [["objects", "refs"], ["HEAD", "commondir"]];

/// Whether `path` is or is in what names a repository to git: a `.git` folder, or the `.git` file
/// that leads to one, itself included; or whether it is in a git folder of another name, known by
/// what it holds ([`GIT_FOLDERS`]), or would make a folder one: what holds one part gets no
/// second, so one taken apart and changed is not put together again. `there` says whether anything
/// is at a path.
#[must_use]
pub fn in_git_folder(path: &Path, flavor: PathFlavor, there: impl Fn(&Path) -> bool) -> bool {
    path.ancestors().any(|at| {
        let (Some(name), Some(folder)) = (at.file_name(), at.parent()) else {
            return false;
        };
        let name = name.to_string_lossy();
        let named = |other: &str| is_named(&name, other, flavor);
        let holds = |part: &&str| named(part) || there(&folder.join(part));
        named(".git") || (GIT_FOLDERS.iter()).any(|parts| parts.iter().all(holds))
    })
}

/// Whether an entry called `name` may be the one called `other` (ASCII): compared as a disk that
/// ignores case takes it, on every system (by capitals, since the long s, U+017F, is an `s` to such
/// a disk), and as `flavor`'s system takes it: Windows drops the dots and spaces a name ends with
/// and reads what follows a `:` as a stream of the same file.
fn is_named(name: &str, other: &str, flavor: PathFlavor) -> bool {
    let name = match flavor {
        PathFlavor::Posix => name,
        PathFlavor::Windows => {
            (name.split(':').next().unwrap_or_default()).trim_end_matches(['.', ' '])
        }
    };
    name.to_uppercase() == other.to_ascii_uppercase()
}

/// `path` (relative, `/`-separated) joined to `root`, `""` and `.` segments dropped as Node's
/// `join` drops them.
///
/// # Errors
/// [`FilesErrorKind::Outside`] for a `..` that would climb above the root (the contract refuses
/// `..` already; this holds without it), a drive prefix, `\` or a NUL.
pub fn joined(root: &Path, path: &str) -> Result<PathBuf, FilesErrorKind> {
    if path.contains(['\\', '\0']) {
        return Err(FilesErrorKind::Outside);
    }
    let mut out = root.to_path_buf();
    let mut depth = 0_usize;
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                depth = depth.checked_sub(1).ok_or(FilesErrorKind::Outside)?;
                out.pop();
            }
            name => {
                if !is_entry_name(name) {
                    return Err(FilesErrorKind::Outside);
                }
                out.push(name);
                depth = depth.saturating_add(1);
            }
        }
    }
    if !inside(&out, root) {
        return Err(FilesErrorKind::Outside);
    }
    Ok(out)
}

/// A path resolved inside its root.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Resolved {
    /// The path as it was named, joined to the root.
    pub named: PathBuf,
    /// Where it really leads, every link followed: the path that was checked.
    pub real: PathBuf,
}

/// The absolute path of `path` inside `root` (a real path), decided by its
/// segments, then by where `real_of` says the joined path (or its nearest existing ancestor, the
/// folder a new file would go in) really leads, so a link pointing out of the root is refused for
/// a path that exists and for one under it that does not yet.
///
/// # Errors
/// [`Refused::Kind`] with `outside` when the path leaves the root either way;
/// [`Refused::Read`] with what `real_of` failed with.
pub fn resolve_inside<E>(
    root: &Path,
    path: &str,
    real_of: impl FnOnce(&Path) -> Result<PathBuf, E>,
) -> Result<Resolved, Refused<E>> {
    let named = joined(root, path).map_err(Refused::Kind)?;
    let real = real_of(&named).map_err(Refused::Read)?;
    if inside(&real, root) {
        Ok(Resolved { named, real })
    } else {
        Err(Refused::Kind(FilesErrorKind::Outside))
    }
}

/// `a/b` for the folder of a path relative to the root; `""` for the root itself.
#[must_use]
pub fn folder_of(relative: &str) -> &str {
    relative.rsplit_once('/').map_or("", |(folder, _)| folder)
}

/// A path under `root` as the watch says it: relative, `/` between its segments, `""` for the
/// root itself; `None` when it is not under the root or not UTF-8 (what changed is then not
/// known by name).
#[must_use]
pub fn relative(root: &Path, path: &Path) -> Option<String> {
    let rest = path.strip_prefix(root).ok()?;
    let mut out = String::with_capacity(rest.as_os_str().len());
    for part in rest.components() {
        let Component::Normal(name) = part else {
            return None;
        };
        if !out.is_empty() {
            out.push('/');
        }
        out.push_str(name.to_str()?);
    }
    Some(out)
}
