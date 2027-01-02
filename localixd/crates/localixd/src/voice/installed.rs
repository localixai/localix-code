//! The files of `voice/` as they are read: what was installed is known by its size and its digest (`kept.json`), and a file is held
//! to them as its bytes go by, so nothing is heard or said with one that was cut short or changed since. One installed by a
//! localixd that kept neither is taken as it is.

use std::fs::File;
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use localixd_nets::files::{Files, Source};
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use tokio::sync::mpsc;

use super::Lines;
use super::folder;

/// How many files wait to be looked at: more than one voice reads.
pub(super) const SPOILT: usize = 16;

/// A file as it was installed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct Made {
    size: u64,
    sha256: String,
}

/// The digest as it is written.
fn hex(digest: Sha256) -> String {
    use std::fmt::Write as _;
    let bytes = digest.finalize();
    bytes.iter().fold(String::new(), |mut hex, byte| {
        // Written to memory, it does not fail.
        let _written = write!(hex, "{byte:02x}");
        hex
    })
}

impl Made {
    /// What the file at `path` is now.
    ///
    /// # Errors
    /// When it cannot be read.
    pub(super) fn of(path: &Path) -> io::Result<Self> {
        let (mut file, mut digest) = (File::open(path)?, Sha256::new());
        let mut part = vec![0; 1 << 16];
        let mut size = 0;
        loop {
            match file.read(&mut part)? {
                0 => break,
                read => {
                    digest.update(part.get(..read).unwrap_or_default());
                    size += read as u64;
                }
            }
        }
        Ok(Self {
            size,
            sha256: hex(digest),
        })
    }
}

/// Why a file is not read on.
fn other() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "it is not as it was installed")
}

/// The bytes of a file, the last of them given only where all are those that were installed.
struct Held {
    file: File,
    made: Made,
    left: u64,
    digest: Sha256,
}

impl Read for Held {
    fn read(&mut self, into: &mut [u8]) -> io::Result<usize> {
        if self.left == 0 || into.is_empty() {
            return Ok(0);
        }
        let most = usize::try_from(self.left).map_or(into.len(), |left| left.min(into.len()));
        let into = into.get_mut(..most).unwrap_or_default();
        let read = self.file.read(into)?;
        self.digest.update(into.get(..read).unwrap_or_default());
        self.left -= read as u64;
        let whole = self.left > 0 || hex(self.digest.clone()) == self.made.sha256;
        if read > 0 && whole {
            Ok(read)
        } else {
            Err(other())
        }
    }
}

/// The folder's files, and where it is said that one is not what it was.
#[derive(Debug, Clone)]
pub struct Installed {
    root: PathBuf,
    spoilt: mpsc::Sender<String>,
    log: Lines,
}

impl Installed {
    pub(super) const fn new(root: PathBuf, spoilt: mpsc::Sender<String>, log: Lines) -> Self {
        Self { root, spoilt, log }
    }
}

impl Files for Installed {
    fn open(&self, name: &str) -> io::Result<Source> {
        let file = File::open(self.root.join(name))?;
        let size = file.metadata()?.len();
        let long = usize::try_from(size).map_err(io::Error::other)?;
        let bytes: Box<dyn Read + Send> = match folder::made(&self.root, &self.log, name) {
            None => Box::new(file),
            Some(made) if made.size == size => Box::new(Held {
                file,
                left: size,
                made,
                digest: Sha256::new(),
            }),
            Some(_) => return Err(other()),
        };
        Ok(Source { bytes, long })
    }

    fn damaged(&self, name: &str) {
        // From a voice's own thread, which may wait; the daemon ends when nobody listens.
        drop(self.spoilt.blocking_send(name.to_owned()));
    }
}
