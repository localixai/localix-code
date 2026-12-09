//! What a person does to a project's files from its tree: a file or a folder made, one renamed,
//! one moved into another folder, one sent to the trash. The window decides only what the
//! person asked: a name a folder can hold, a path as the tree writes one (`within`), a folder
//! never moved into itself. The change itself is made by [`Files`], localixd's files calls in
//! the app, which never write over what is there: a name in use is refused, and says so.

use std::path::Path;
use std::sync::Arc;

use super::text::{Shape, Stamp, Text, Unread, Unwritten};
use super::{Listing, within};

/// Why nothing was done.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Refused {
    /// The name is none a folder can hold.
    Name,
    /// Something of this name is there already.
    Taken(String),
    /// A folder goes into neither itself nor a folder under it.
    Inside,
    /// It would leave the project's folder (a link that leads out).
    Outside,
    /// What was named is not there.
    Gone,
    /// The system would not: its words.
    Failed(String),
}

impl Refused {
    /// What happened, as the person is told it.
    pub fn said(&self) -> String {
        match self {
            Self::Name => "A name can’t be empty, “.” or “..”, or contain “/”.".into(),
            Self::Taken(name) => format!("The name “{name}” is already taken."),
            Self::Inside => "A folder can’t be moved into itself.".into(),
            Self::Outside => "It would leave the project’s folder.".into(),
            Self::Gone => "It is no longer there.".into(),
            Self::Failed(why) => format!("{}.", why.trim_end_matches('.')),
        }
    }
}

/// Who hears a root's changes: the folders under it whose entries or files changed, as paths
/// from it (`""` the root), or none when everything is to be read again. Called on another
/// thread, so it only hands the news on.
pub type Heard = Arc<dyn Fn(Option<&[String]>) + Send + Sync>;

/// A root heard while it lives.
pub type Watching = Box<dyn Send + Sync>;

/// A project's files as the window reads, writes and follows them: in the app localixd, the
/// one owner of a person's files for every client. Each path is as the tree writes one, under
/// `root`; nothing is written over what is there.
pub trait Files: Send + Sync {
    /// The entries of folder `path` (`""` the root), as the tree shows them; none when it is no
    /// folder there or cannot be read.
    fn list(&self, root: &Path, path: &str) -> Option<Listing>;

    /// The file at `path` as an editor holds it.
    ///
    /// # Errors
    /// Why it is not text an editor takes, or is not there.
    fn read(&self, root: &Path, path: &str) -> Result<Text, Unread>;

    /// `text` written as the file at `path` in `shape`, in place of the bytes `base` names
    /// (none: a file that must not be there); the stamp of what is written.
    ///
    /// # Errors
    /// [`Unwritten::Moved`] when the file is not what `base` names any more.
    fn write(
        &self,
        root: &Path,
        path: &str,
        text: &str,
        shape: Shape,
        base: Option<&Stamp>,
    ) -> Result<Stamp, Unwritten>;

    /// Everything under `root` followed, `heard` told of each change until the answer drops.
    ///
    /// # Errors
    /// Why it is not followed.
    fn watch(&self, root: &Path, heard: Heard) -> Result<Watching, String>;

    /// An empty file (or, `folder`, a folder) made at `path`.
    ///
    /// # Errors
    /// [`Refused::Taken`] when anything is there; [`Refused::Gone`] when its folder is not.
    fn make(&self, root: &Path, path: &str, folder: bool) -> Result<(), Refused>;

    /// The entry at `from` moved to `to`; to a name that differs only in the letters' case on a
    /// disk that does not tell them apart, too.
    ///
    /// # Errors
    /// [`Refused::Taken`] when another entry is at `to`; [`Refused::Gone`] when `from` or
    /// `to`'s folder is not there.
    fn shift(&self, root: &Path, from: &str, to: &str) -> Result<(), Refused>;

    /// The entry at `path`, a folder whole, moved to the person's trash.
    ///
    /// # Errors
    /// [`Refused::Gone`] when it is not there; the system's words when it has no trash there.
    fn trash(&self, root: &Path, path: &str) -> Result<(), Refused>;
}

/// Whether `name` is one a folder can hold: a single name, not `.` or `..`, of words a person
/// can type, short enough for any disk.
pub fn named(name: &str) -> bool {
    !name.trim().is_empty()
        && name != "."
        && name != ".."
        && name.len() <= 255
        && !name.contains(['/', '\0', '\n', '\r'])
}

/// `name` in the folder `dir` names, as the tree writes its path.
fn under(dir: &str, name: &str) -> String {
    if dir.is_empty() {
        name.to_string()
    } else {
        format!("{dir}/{name}")
    }
}

/// `path` as the tree writes it, an entry and not the root: what names nothing is gone.
fn entry(root: &Path, path: &str) -> Result<(), Refused> {
    (within(root, path).filter(|_| !path.is_empty()))
        .map(drop)
        .ok_or(Refused::Gone)
}

/// An empty file (or, `folder`, a folder) named `name` made in folder `dir` of `root`: its path.
pub fn make(
    entries: &dyn Files,
    root: &Path,
    dir: &str,
    name: &str,
    folder: bool,
) -> Result<String, Refused> {
    if !named(name) {
        return Err(Refused::Name);
    }
    within(root, dir).ok_or(Refused::Gone)?;
    let path = under(dir, name);
    entries.make(root, &path, folder)?;
    Ok(path)
}

/// The entry at `path` of `root` named `name` from now on, in the folder it is in: its path.
pub fn rename(entries: &dyn Files, root: &Path, path: &str, name: &str) -> Result<String, Refused> {
    if !named(name) {
        return Err(Refused::Name);
    }
    entry(root, path)?;
    let (dir, old) = path.rsplit_once('/').unwrap_or(("", path));
    if old == name {
        return Ok(path.to_string());
    }
    let now = under(dir, name);
    entries.shift(root, path, &now)?;
    Ok(now)
}

/// The entry at `path` of `root` moved into folder `into`, under its own name: its path. One
/// already there stays where it is.
pub fn move_into(
    entries: &dyn Files,
    root: &Path,
    path: &str,
    into: &str,
) -> Result<String, Refused> {
    entry(root, path)?;
    let (dir, name) = path.rsplit_once('/').unwrap_or(("", path));
    if into == path
        || into
            .strip_prefix(path)
            .is_some_and(|rest| rest.starts_with('/'))
    {
        return Err(Refused::Inside);
    }
    within(root, into).ok_or(Refused::Gone)?;
    if dir == into {
        return Ok(path.to_string());
    }
    let now = under(into, name);
    entries.shift(root, path, &now)?;
    Ok(now)
}

/// The entry at `path` of `root`, a folder whole, moved to the person's trash.
pub fn trash(entries: &dyn Files, root: &Path, path: &str) -> Result<(), Refused> {
    entry(root, path)?;
    entries.trash(root, path)
}

/// [`Files`] made on the disk itself, as localixd makes them: the tests' stand-in.
#[cfg(test)]
#[path = "ops_disk_tests.rs"]
pub(crate) mod disk;

#[cfg(test)]
#[path = "ops_tests.rs"]
mod tests;
