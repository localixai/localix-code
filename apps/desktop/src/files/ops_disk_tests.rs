//! [`Files`] made on the disk itself, as localixd makes them, for the tests of the tree and the
//! editor: a folder listed, a file read with its SHA-256 and written only over the version a
//! write names, a root's changes told when the test tells them ([`tell`]: the disk is followed by
//! nobody, as localixd's notice comes only when it comes), nothing written over what is
//! there (the same entry under another case of its name aside), a missing entry or folder told
//! as gone, and the trash a plain delete.

use std::io::{self, Read as _};
use std::os::unix::fs::MetadataExt as _;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

use sha2::{Digest as _, Sha256};

use super::super::Listing;
use super::super::text::{self, LARGEST, Shape, Stamp, Text, Unread, Unwritten};
use super::{Files, Heard, Refused, Watching};

/// How much of a file's start is looked at for what no text holds.
const LOOKED_AT: usize = 8 * 1024;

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

/// The stamp of `bytes`, as localixd says one.
fn stamp(bytes: &[u8]) -> Stamp {
    let hash = (Sha256::digest(bytes).iter()).fold(String::new(), |mut hash, byte| {
        use std::fmt::Write as _;
        let _ = write!(hash, "{byte:02x}");
        hash
    });
    Stamp::new(bytes.len() as u64, hash)
}

/// The bytes at `at`, no more than an editor takes; none when nothing is there.
fn bytes(at: &Path) -> Result<Option<Vec<u8>>, Unread> {
    let file = match std::fs::File::open(at) {
        Ok(file) => file,
        Err(why) if why.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(why) => return Err(why.into()),
    };
    let about = file.metadata()?;
    if about.is_dir() {
        return Err(Unread::Folder);
    }
    if about.len() > LARGEST {
        return Err(Unread::Large(about.len()));
    }
    let mut bytes = vec![];
    (&file).take(LARGEST + 1).read_to_end(&mut bytes)?;
    Ok(Some(bytes))
}

/// A root listened to: who hears it, by the number its watch drops it by.
struct Listener {
    number: u64,
    root: PathBuf,
    heard: Heard,
}

/// Every root a test's tree or editor listens to. Each test works in a folder of its own, so
/// tests that run side by side never hear each other.
static LISTENING: Mutex<Vec<Listener>> = Mutex::new(Vec::new());

/// The number of the next watch.
static NEXT: AtomicU64 = AtomicU64::new(0);

/// A watch of the stand-in: dropped, its root is heard no more.
struct Listening(u64);

impl Drop for Listening {
    fn drop(&mut self) {
        crate::lock(&LISTENING).retain(|listener| listener.number != self.0);
    }
}

/// What localixd's notice would say of `root`: these folders (paths from `root`, `""` the root
/// itself) changed, or with `None` everything is to be read again. Each watch of `root` hears
/// it, on the caller's thread, as a watch hears the daemon's notice on the client's.
pub(crate) fn tell(root: &Path, dirs: Option<&[&str]>) {
    let root = root.canonicalize().unwrap_or_else(|_| root.to_owned());
    let dirs: Option<Vec<String>> = dirs.map(|dirs| dirs.iter().map(|&dir| dir.into()).collect());
    let heard: Vec<Heard> = (crate::lock(&LISTENING).iter())
        .filter(|listener| listener.root == root)
        .map(|listener| std::sync::Arc::clone(&listener.heard))
        .collect();
    for heard in heard {
        heard(dirs.as_deref());
    }
}

impl Files for OnDisk {
    fn list(&self, root: &Path, path: &str) -> Option<Listing> {
        super::super::list(&super::super::within(root, path)?).ok()
    }

    fn read(&self, root: &Path, path: &str) -> Result<Text, Unread> {
        let bytes = bytes(&root.join(path))?.ok_or(Unread::Gone)?;
        if bytes.len() as u64 > LARGEST {
            return Err(Unread::Large(bytes.len() as u64));
        }
        let looked_at = bytes.get(..LOOKED_AT).unwrap_or(&bytes);
        if looked_at.contains(&0) {
            return Err(Unread::Binary);
        }
        let stamp = stamp(&bytes);
        let whole = String::from_utf8(bytes).map_err(|_not_utf8| Unread::Binary)?;
        Ok(text::held(whole, stamp))
    }

    fn write(
        &self,
        root: &Path,
        path: &str,
        text: &str,
        shape: Shape,
        base: Option<&Stamp>,
    ) -> Result<Stamp, Unwritten> {
        let at = root.join(path);
        let failed = |why: &dyn std::fmt::Display| Unwritten::Failed(why.to_string());
        let now = match bytes(&at) {
            Ok(now) => now.map(|now| stamp(&now)),
            Err(Unread::Large(_)) => return Err(Unwritten::Moved),
            Err(why) => return Err(failed(&format!("{why:?}"))),
        };
        if now.as_ref() != base {
            return Err(Unwritten::Moved);
        }
        let whole = text::written(text, shape);
        std::fs::write(&at, whole.as_bytes()).map_err(|why| failed(&why))?;
        Ok(stamp(whole.as_bytes()))
    }

    fn watch(&self, root: &Path, heard: Heard) -> Result<Watching, String> {
        let root: PathBuf = root.canonicalize().map_err(|why| why.to_string())?;
        let number = NEXT.fetch_add(1, Ordering::Relaxed);
        crate::lock(&LISTENING).push(Listener {
            number,
            root,
            heard,
        });
        Ok(Box::new(Listening(number)))
    }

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
