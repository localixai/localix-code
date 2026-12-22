//! The servers on this phone, as kept in the app's storage. Each has a folder of its own under
//! `s/<id>` (short, since a Unix socket's path inside it must fit the kernel's limit):
//!
//! - `server.json`: its name, the agents the person chose and the port it last listened on;
//! - `r/`: its own Ubuntu, so removing it frees all it took, and one server's agents and sign-ins
//!   never meet another's;
//! - `done/`: a mark per step taken, holding the version taken, so an install resumes where it
//!   stopped and a newer pin takes the step again;
//! - `token`, `keys.json`: this app's device token and the keys the person gave its agents, kept
//!   outside the system its programs see, readable only by the app (0600).
//!
//! The downloads are kept once for every server in `c/`, and the system prepared for every server
//! in `b/` (`base`).

use std::collections::BTreeSet;
use std::fs;
use std::io;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::plan::{Agent, PREPARE, Step};

/// A server's record in its folder.
const RECORD: &str = "server.json";

/// One server as kept.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Record {
    /// Its id, the name of its folder.
    pub id: String,
    /// What a person calls it.
    pub name: String,
    /// The agents put into it.
    pub agents: BTreeSet<Agent>,
    /// The loopback port it last listened on.
    #[serde(default)]
    pub port: Option<u16>,
}

/// The folders of the app's servers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Shelf {
    base: PathBuf,
}

impl Shelf {
    /// The servers kept under `base` (the app's files folder).
    pub fn new(base: &Path) -> Self {
        Self {
            base: base.to_path_buf(),
        }
    }

    /// The downloads' cache, shared by every server.
    pub fn cache(&self) -> PathBuf {
        self.base.join("c")
    }

    /// A server's folder.
    pub fn dir(&self, id: &str) -> PathBuf {
        self.base.join("s").join(id)
    }

    /// A server's Ubuntu.
    pub fn root(&self, id: &str) -> PathBuf {
        self.dir(id).join("r")
    }

    /// Every server kept, by id; a folder whose record does not read is passed over.
    pub fn list(&self) -> Vec<Record> {
        let Ok(entries) = fs::read_dir(self.base.join("s")) else {
            return Vec::new();
        };
        let mut records: Vec<Record> = entries
            .filter_map(Result::ok)
            .filter_map(|entry| self.read(&entry.file_name().to_string_lossy()))
            .collect();
        records.sort_by(|a, b| a.id.cmp(&b.id));
        records
    }

    /// One server's record.
    pub fn read(&self, id: &str) -> Option<Record> {
        if !valid_id(id) {
            return None;
        }
        let text = fs::read_to_string(self.dir(id).join(RECORD)).ok()?;
        serde_json::from_str::<Record>(&text)
            .ok()
            .filter(|record| record.id == id)
    }

    /// One server's record, or that there is none.
    pub fn known(&self, id: &str) -> io::Result<Record> {
        self.read(id)
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "no such server"))
    }

    /// Writes a record, its folder made when new.
    pub fn write(&self, record: &Record) -> io::Result<()> {
        if !valid_id(&record.id) {
            return Err(invalid_id(&record.id));
        }
        let dir = self.dir(&record.id);
        fs::create_dir_all(&dir)?;
        let text = serde_json::to_string_pretty(record).map_err(io::Error::other)?;
        write_whole(&dir.join(RECORD), text.as_bytes(), false)
    }

    /// A new server: an id no other has (made from `seed`), its name and agents.
    pub fn create(&self, name: &str, agents: &[Agent], seed: u64) -> io::Result<Record> {
        let taken: BTreeSet<String> = self.list().into_iter().map(|r| r.id).collect();
        let id = (0..u64::from(u16::MAX))
            .map(|n| id_of(seed.wrapping_add(n.wrapping_mul(0x9e37_79b9_7f4a_7c15))))
            .find(|id| !taken.contains(id) && !self.dir(id).exists())
            .ok_or_else(|| io::Error::other("no id is free"))?;
        let record = Record {
            id,
            name: name_or_default(name, taken.len()),
            agents: agents.iter().copied().collect(),
            port: None,
        };
        self.write(&record)?;
        Ok(record)
    }

    /// Whether a step's mark says it was taken at its current pin. A server whose system was made
    /// in place, before systems were prepared once and copied, has the copy by the marks of the
    /// steps that made it.
    pub fn is_done(&self, id: &str, step: Step) -> bool {
        let marked = |step: Step| {
            fs::read_to_string(self.dir(id).join("done").join(step.mark()))
                .is_ok_and(|pin| pin == step.pin())
        };
        marked(step) || (step == Step::Copy && PREPARE.into_iter().all(marked))
    }

    /// Whether the server has its own system, whatever pins it was made from: a copy was marked,
    /// or the steps that made one in place were. Such a server is brought up to date by its
    /// updates, never copied over on a start.
    pub fn has_system(&self, id: &str) -> bool {
        let marked = |step: Step| self.dir(id).join("done").join(step.mark()).exists();
        marked(Step::Copy) || PREPARE.into_iter().all(marked)
    }

    /// Marks a step taken.
    pub fn mark(&self, id: &str, step: Step) -> io::Result<()> {
        if !valid_id(id) {
            return Err(invalid_id(id));
        }
        let done = self.dir(id).join("done");
        fs::create_dir_all(&done)?;
        fs::write(done.join(step.mark()), step.pin())
    }

    /// Takes every mark away, so the next install takes every step again.
    pub fn unmark(&self, id: &str) -> io::Result<()> {
        if !valid_id(id) {
            return Err(invalid_id(id));
        }
        remove_tree(&self.dir(id).join("done"))
    }

    /// Removes a server and everything it holds; how many bytes that freed. Its record goes last,
    /// so a removal cut short leaves it on the list, to be removed again.
    pub fn remove(&self, id: &str) -> io::Result<u64> {
        if !valid_id(id) {
            return Err(invalid_id(id));
        }
        let dir = self.dir(id);
        let size = size_of(&dir);
        // A link in the folder's place is taken away alone, as `remove_tree` does.
        if fs::symlink_metadata(&dir).is_ok_and(|meta| meta.is_dir()) {
            for entry in fs::read_dir(&dir)? {
                let entry = entry?;
                if entry.file_name() != RECORD {
                    remove_tree(&entry.path())?;
                }
            }
        }
        remove_tree(&dir)?;
        Ok(size)
    }

    /// A small secret file of a server (its token, its keys): written whole, 0600.
    pub fn put_secret(&self, id: &str, name: &str, bytes: &[u8]) -> io::Result<()> {
        if !valid_id(id) {
            return Err(invalid_id(id));
        }
        write_whole(&self.dir(id).join(name), bytes, true)
    }

    /// A secret file's text, when there is one.
    pub fn secret(&self, id: &str, name: &str) -> Option<String> {
        if !valid_id(id) {
            return None;
        }
        fs::read_to_string(self.dir(id).join(name)).ok()
    }
}

/// Whether `id` has the exact six-character lowercase hex form produced by [`id_of`].
pub fn valid_id(id: &str) -> bool {
    id.len() == 6
        && id
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn invalid_id(id: &str) -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidInput,
        format!("invalid server id: {id}"),
    )
}

/// A six-letter id from a number.
fn id_of(seed: u64) -> String {
    format!("{:06x}", seed & 0xff_ffff)
}

/// The name a person typed, or one numbered after the servers there are.
fn name_or_default(name: &str, count: usize) -> String {
    let name = name.trim();
    if !name.is_empty() {
        return name.chars().take(60).collect();
    }
    if count == 0 {
        "This phone".to_owned()
    } else {
        format!("This phone {}", count + 1)
    }
}

/// Writes a file whole: into a file beside it, then renamed over it.
pub(crate) fn write_whole(path: &Path, bytes: &[u8], secret: bool) -> io::Result<()> {
    let aside = path.with_extension("part");
    fs::write(&aside, bytes)?;
    if secret {
        set_mode(&aside, 0o600)?;
    }
    fs::rename(aside, path)
}

/// Sets a path's permission bits.
pub(crate) fn set_mode(path: &Path, mode: u32) -> io::Result<()> {
    fs::set_permissions(path, fs::Permissions::from_mode(mode))
}

/// The bytes a folder's files take, links not followed.
pub fn size_of(path: &Path) -> u64 {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return 0;
    };
    if !meta.is_dir() {
        return meta.len();
    }
    fs::read_dir(path).map_or(0, |entries| {
        entries
            .filter_map(Result::ok)
            .map(|entry| size_of(&entry.path()))
            .sum()
    })
}

/// Removes a folder and all in it, making each folder writable first (a system's own folders may
/// be read-only, which would stop the removal).
pub fn remove_tree(path: &Path) -> io::Result<()> {
    let meta = match fs::symlink_metadata(path) {
        Ok(meta) => meta,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    };
    if !meta.is_dir() {
        return fs::remove_file(path);
    }
    set_mode(path, 0o700)?;
    for entry in fs::read_dir(path)? {
        remove_tree(&entry?.path())?;
    }
    fs::remove_dir(path)
}

#[cfg(test)]
#[path = "servers_tests.rs"]
mod tests;
