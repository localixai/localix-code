//! The tree's changes to a project's files made by localixd ([`Entries`] in the app): the same
//! files calls the editor's and the phone's clients make, so where a path may go, what a name in
//! use is and where the trash is are the daemon's to decide. What it refuses is told in the
//! tree's words; with no localixd the change is refused and said so.

use std::path::Path;

use crate::files::ops::{Entries, Refused};
use crate::terminal::daemon::{Client, FileRefused};

/// [`Entries`] through the app's connection to localixd.
pub(super) struct Daemon;

/// The daemon's connection, or why there is none.
fn client() -> Result<&'static Client, Refused> {
    super::places::daemon_here()
        .ok_or_else(|| Refused::Failed("localixd isn’t running, so nothing was changed".into()))
}

/// What localixd refused, as the tree tells it: `to` names the entry a clash is about.
fn told(refused: FileRefused, to: &str) -> Refused {
    match refused {
        FileRefused::Gone => Refused::Gone,
        FileRefused::Taken => Refused::Taken(to.rsplit('/').next().unwrap_or(to).to_owned()),
        FileRefused::Outside => Refused::Outside,
        FileRefused::Failed(why) => Refused::Failed(why),
    }
}

/// `root` as localixd takes it: a path in words.
fn root_of(root: &Path) -> Result<&str, Refused> {
    root.to_str().ok_or_else(|| {
        Refused::Failed("the project’s folder has a name localixd can’t take".into())
    })
}

impl Entries for Daemon {
    fn make(&self, root: &Path, path: &str, folder: bool) -> Result<(), Refused> {
        let (client, root) = (client()?, root_of(root)?);
        let made = match folder {
            true => client.make_folder(root, path),
            false => client.make_file(root, path),
        };
        made.map_err(|refused| told(refused, path))
    }

    fn shift(&self, root: &Path, from: &str, to: &str) -> Result<(), Refused> {
        let (client, root) = (client()?, root_of(root)?);
        (client.move_entry(root, from, to)).map_err(|refused| told(refused, to))
    }

    fn trash(&self, root: &Path, path: &str) -> Result<(), Refused> {
        let (client, root) = (client()?, root_of(root)?);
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
