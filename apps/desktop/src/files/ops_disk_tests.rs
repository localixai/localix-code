//! [`Entries`] made on the disk itself, as localixd makes them, for the tests of what the tree
//! does: nothing written over what is there (the same entry under another case of its name
//! aside), a missing entry or folder told as gone, and the trash a plain delete.

use std::io;
use std::os::unix::fs::MetadataExt as _;
use std::path::Path;

use super::{Entries, Refused};

/// The stand-in.
pub(crate) struct OnDisk;

fn told(why: &io::Error) -> Refused {
    let gone = matches!(
        why.kind(),
        io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
    );
    if gone {
        return Refused::Gone;
    }
    Refused::Failed(why.to_string())
}

/// The last name of `path`.
fn name(path: &str) -> String {
    path.rsplit('/').next().unwrap_or(path).to_owned()
}

impl Entries for OnDisk {
    fn make(&self, root: &Path, path: &str, folder: bool) -> Result<(), Refused> {
        let at = root.join(path);
        let made = if folder {
            std::fs::DirBuilder::new().create(&at)
        } else {
            (std::fs::OpenOptions::new().write(true).create_new(true))
                .open(&at)
                .map(drop)
        };
        made.map_err(|why| {
            if why.kind() == io::ErrorKind::AlreadyExists {
                return Refused::Taken(name(path));
            }
            told(&why)
        })
    }

    fn shift(&self, root: &Path, from: &str, to: &str) -> Result<(), Refused> {
        let (source, target) = (root.join(from), root.join(to));
        let mine = source.symlink_metadata().map_err(|why| told(&why))?;
        if let Ok(there) = target.symlink_metadata()
            && (there.dev(), there.ino()) != (mine.dev(), mine.ino())
        {
            return Err(Refused::Taken(name(to)));
        }
        std::fs::rename(&source, &target).map_err(|why| told(&why))
    }

    fn trash(&self, root: &Path, path: &str) -> Result<(), Refused> {
        let at = root.join(path);
        let gone = match at.symlink_metadata().map_err(|why| told(&why))? {
            entry if entry.is_dir() => std::fs::remove_dir_all(&at),
            _ => std::fs::remove_file(&at),
        };
        gone.map_err(|why| told(&why))
    }
}
