//! The app's own small secrets, kept for the page outside its storage: a Localix Account's
//! refresh token and the sign-in under way (its `state` and PKCE verifier). A page's storage is
//! readable by every later script of its origin and outlives nothing the person controls; this
//! file is the app's alone (its private files, 0600), as the agents' keys are, outlives the
//! process Android ends when it likes, and is emptied of a key the moment the page forgets it
//! (Sign Out).
//!
//! What is kept is one small JSON object of names to texts, and the file holds it sealed: a
//! versioned JSON object, `{"version":2,"sealed":"…"}`, whose `sealed` is that object encrypted
//! by a key of the phone's own keystore ([`Seal`]; on Android an AES-GCM key of the Android
//! Keystore that never leaves it, `KeptSeal.kt`). The Rust side sees the sealed text only as it
//! goes to and from the file, so a copy of the app's folder carries no token that opens anywhere
//! else. A file of the first shape (the plain object, no version) is read once and written back
//! sealed. A sealed file this phone's key does not open (the folder came from another phone, or
//! the key was cleared with the app's data) holds nothing usable: it reads as nothing kept and is
//! removed, so the person signs in again.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::Path;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::local::servers::write_whole;

/// The file's name in the app's private files.
pub const FILE: &str = "kept.json";
/// The shape the file is written in: the kept object sealed by the phone's key.
pub const VERSION: u32 = 2;
/// How many names the page may keep, and how long a name and a text may be: a session's few
/// tokens, never a store for anything else.
const MOST_NAMES: usize = 16;
const LONGEST_NAME: usize = 64;
const LONGEST_TEXT: usize = 16 * 1024;

/// One write at a time: each reads the file, changes one name, and writes it whole.
static WRITING: Mutex<()> = Mutex::new(());

/// The phone's keystore, as the file uses it: what it seals only it opens.
pub trait Seal {
    /// The text `plain` sealed by the phone's key, as text.
    fn seal(&self, plain: &str) -> io::Result<String>;
    /// The text a `seal` gave, opened; an error when this phone's key does not open it.
    fn open(&self, sealed: &str) -> io::Result<String>;
}

/// The file as it is written now.
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Sealed {
    version: u32,
    sealed: String,
}

/// The file in any shape it was written in: sealed, or the first shape's plain object. A plain
/// object's values are texts, so its `version` (were a name so called) never reads as a number.
#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum OnDisk {
    Sealed(Sealed),
    Plain(BTreeMap<String, String>),
}

/// Everything kept; nothing when the file is not there yet or does not open on this phone. A
/// plain file of the first shape is sealed in place as it is read (left as it was when sealing
/// fails, to be sealed at the next read or write).
pub fn read(path: &Path, seal: &dyn Seal) -> io::Result<BTreeMap<String, String>> {
    let _one = WRITING
        .lock()
        .map_err(|_| io::Error::other("a write failed midway"))?;
    read_held(path, seal)
}

/// `read`, with the one write's lock already held.
fn read_held(path: &Path, seal: &dyn Seal) -> io::Result<BTreeMap<String, String>> {
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(BTreeMap::new()),
        Err(error) => return Err(error),
    };
    match serde_json::from_slice::<OnDisk>(&bytes).map_err(io::Error::other)? {
        OnDisk::Plain(kept) => {
            drop(write_sealed(path, &kept, seal));
            Ok(kept)
        }
        OnDisk::Sealed(file) => match opened(&file, seal) {
            Some(kept) => Ok(kept),
            None => {
                drop(fs::remove_file(path));
                Ok(BTreeMap::new())
            }
        },
    }
}

/// The kept object a sealed file holds; none when it is of another version or does not open.
fn opened(file: &Sealed, seal: &dyn Seal) -> Option<BTreeMap<String, String>> {
    if file.version != VERSION {
        return None;
    }
    let plain = seal.open(&file.sealed).ok()?;
    serde_json::from_str(&plain).ok()
}

/// Writes `kept` whole, sealed by the phone's key.
fn write_sealed(path: &Path, kept: &BTreeMap<String, String>, seal: &dyn Seal) -> io::Result<()> {
    let plain = serde_json::to_string(kept).map_err(io::Error::other)?;
    let file = Sealed {
        version: VERSION,
        sealed: seal.seal(&plain)?,
    };
    let bytes = serde_json::to_vec(&file).map_err(io::Error::other)?;
    write_whole(path, &bytes, true)
}

/// Keeps `value` under `name`, or forgets the name (`None`).
pub fn write(path: &Path, name: &str, value: Option<&str>, seal: &dyn Seal) -> io::Result<()> {
    let named = !name.is_empty()
        && name.len() <= LONGEST_NAME
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte));
    if !named {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "not a kept name",
        ));
    }
    if value.is_some_and(|text| text.len() > LONGEST_TEXT) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "too long to keep",
        ));
    }
    let _one = WRITING
        .lock()
        .map_err(|_| io::Error::other("a write failed midway"))?;
    let mut kept = read_held(path, seal)?;
    match value {
        Some(text) => {
            kept.insert(name.to_owned(), text.to_owned());
        }
        None => {
            kept.remove(name);
        }
    }
    if kept.len() > MOST_NAMES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "too many kept names",
        ));
    }
    write_sealed(path, &kept, seal)
}

#[cfg(test)]
#[path = "kept_tests.rs"]
mod tests;
