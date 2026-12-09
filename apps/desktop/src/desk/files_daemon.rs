//! A project's files read, written and followed by localixd ([`Files`] in the app): the same
//! files calls the editor's and the phone's clients make, so what a folder holds, a file's
//! version, where a path may go, what a name in use is and where the trash is are the daemon's
//! to decide. What it refuses is told in the window's words; with no localixd nothing is read
//! or changed, and that is said.

use std::path::Path;
use std::sync::Arc;

use crate::files::ops::{Files, Heard, Refused, Watching};
use crate::files::text::{self, LARGEST, Shape, Stamp, Text, Unread, Unwritten};
use crate::files::{Entry, Listing};
use crate::terminal::daemon::{Client, FileRefused};

/// [`Files`] through the app's connection to localixd.
pub(super) struct Daemon;

const NOT_RUNNING: &str = "localixd isn’t running";

/// The daemon's connection, or why there is none.
fn client() -> Result<&'static Client, String> {
    super::places::daemon_here().ok_or_else(|| NOT_RUNNING.to_owned())
}

/// What localixd refused, as the tree tells it: `to` names the entry a clash is about.
fn told(refused: FileRefused, to: &str) -> Refused {
    match refused {
        FileRefused::Gone | FileRefused::NotAFile => Refused::Gone,
        FileRefused::Taken => Refused::Taken(to.rsplit('/').next().unwrap_or(to).to_owned()),
        FileRefused::Outside => Refused::Outside,
        FileRefused::Failed(why) => Refused::Failed(why),
    }
}

/// `root` as localixd takes it: a path in words.
fn root_of(root: &Path) -> Result<&str, String> {
    (root.to_str()).ok_or_else(|| "the project’s folder has a name localixd can’t take".into())
}

/// The connection and the root, for a change to the tree.
fn changing(root: &Path) -> Result<(&'static Client, &str), Refused> {
    let not_changed = |why: String| Refused::Failed(format!("{why}, so nothing was changed"));
    Ok((
        client().map_err(not_changed)?,
        root_of(root).map_err(Refused::Failed)?,
    ))
}

/// A count of the wire, as `as_i64` reads it, as a count of the window.
fn count(of: Option<i64>) -> u64 {
    of.and_then(|count| u64::try_from(count).ok()).unwrap_or(0)
}

impl Files for Daemon {
    fn list(&self, root: &Path, path: &str) -> Option<Listing> {
        let (client, root) = (client().ok()?, root_of(root).ok()?);
        let listed = (client.list(root, path))
            .inspect_err(|why| log::debug!("files: {path} of {root} is not listed: {why:?}"))
            .ok()?;
        let more = usize::try_from(count(listed.more.and_then(|more| more.as_i64())))
            .unwrap_or(usize::MAX);
        let found = (listed.entries.into_iter())
            .map(|entry| Entry {
                dir: entry.kind == "dir"
                    || (entry.kind == "link" && entry.target.as_deref() == Some("dir")),
                name: entry.name,
            })
            .collect();
        Some(crate::files::shown(found, more))
    }

    fn read(&self, root: &Path, path: &str) -> Result<Text, Unread> {
        let (client, root) = (
            client().map_err(Unread::Failed)?,
            root_of(root).map_err(Unread::Failed)?,
        );
        let read = client.read(root, path).map_err(|refused| match refused {
            FileRefused::Gone => Unread::Gone,
            FileRefused::NotAFile => Unread::Folder,
            FileRefused::Taken | FileRefused::Outside => Unread::Failed("refused".into()),
            FileRefused::Failed(why) => Unread::Failed(why),
        })?;
        let size = count(read.size.as_i64());
        match read.text {
            _ if read.too_large || size > LARGEST => Err(Unread::Large(size)),
            Some(whole) if !read.binary => Ok(text::held(whole, Stamp::new(size, read.hash))),
            _ => Err(Unread::Binary),
        }
    }

    fn write(
        &self,
        root: &Path,
        path: &str,
        mine: &str,
        shape: Shape,
        base: Option<&Stamp>,
    ) -> Result<Stamp, Unwritten> {
        let client = client().map_err(Unwritten::Failed)?;
        let root = root_of(root).map_err(Unwritten::Failed)?;
        let whole = text::written(mine, shape);
        let hash =
            (client.write(root, path, &whole, base.map(Stamp::hash))).map_err(|refused| {
                match refused {
                    FileRefused::Taken | FileRefused::Gone => Unwritten::Moved,
                    FileRefused::NotAFile => Unwritten::Failed("a folder is there".into()),
                    FileRefused::Outside => Unwritten::Failed("it is outside the project".into()),
                    FileRefused::Failed(why) => Unwritten::Failed(why),
                }
            })?;
        Ok(Stamp::new(whole.len() as u64, hash))
    }

    fn watch(&self, root: &Path, heard: Heard) -> Result<Watching, String> {
        let (client, root) = (client()?, root_of(root)?);
        // The repository's own change names no folder: nothing the tree shows changed.
        let hearer: crate::terminal::daemon::FilesHearer = Arc::new(move |dirs, _| {
            if !dirs.is_some_and(<[String]>::is_empty) {
                heard(dirs);
            }
        });
        Ok(Box::new(client.watch_files(root, hearer)?))
    }

    fn make(&self, root: &Path, path: &str, folder: bool) -> Result<(), Refused> {
        let (client, root) = changing(root)?;
        let made = match folder {
            true => client.make_folder(root, path),
            false => client.make_file(root, path),
        };
        made.map_err(|refused| told(refused, path))
    }

    fn shift(&self, root: &Path, from: &str, to: &str) -> Result<(), Refused> {
        let (client, root) = changing(root)?;
        (client.move_entry(root, from, to)).map_err(|refused| told(refused, to))
    }

    fn trash(&self, root: &Path, path: &str) -> Result<(), Refused> {
        let (client, root) = changing(root)?;
        (client.trash_entry(root, path)).map_err(|refused| told(refused, path))
    }
}

/// The entry at the absolute `path`, a folder whole, moved to the person's trash by localixd:
/// what the window throws away outside a tree (a change discarded in Git, a tab's file). Under
/// test it only goes: no test leaves anything in the trash of whoever runs it.
pub(super) fn trash(path: &Path) -> Result<(), Refused> {
    if cfg!(test) {
        let gone = match path.symlink_metadata() {
            Ok(entry) if entry.is_dir() => std::fs::remove_dir_all(path),
            Ok(_) => std::fs::remove_file(path),
            Err(why) => Err(why),
        };
        return gone.map_err(|why| Refused::Failed(why.to_string()));
    }
    let (Some(folder), Some(name)) = (
        path.parent(),
        path.file_name().and_then(|name| name.to_str()),
    ) else {
        return Err(Refused::Gone);
    };
    Daemon.trash(folder, name)
}
