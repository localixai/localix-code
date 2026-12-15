//! The daemon's two keys, each in a file of its own (0600, PKCS #8 in PEM, S4), made by the first
//! `serve`. `identity.key` is its static X25519 key: browsers pin its public half when they pair,
//! and the account's trust log records it for the other machines, and each opens every stream with
//! it (Noise `IK`), so whoever holds the file is this machine to them; its fingerprint is what a person compares. `device.key` is its Ed25519 key:
//! the daemon proves to the relay it holds it at every connection (`docs/link.md`, "Admission"),
//! and the relay names the machine by the device id derived from it. Neither leaves the machine,
//! and a lost one is a new machine (browsers pair again, the relay lists another device).
//! `localixd identity` shows both.

use std::path::{Path, PathBuf};

use localixd_contracts::wire::base64::{decode, encode};
use localixd_e2e::device::DeviceKey;
use localixd_e2e::{Fingerprint, KeyPair};

/// The Noise key's file in the daemon's folder.
pub const IDENTITY_FILE: &str = "identity.key";

/// The device key's file in the daemon's folder.
pub const DEVICE_FILE: &str = "device.key";

const BEGIN: &str = "-----BEGIN PRIVATE KEY-----";
const END: &str = "-----END PRIVATE KEY-----";

/// Why a key could not be read or made.
#[derive(Debug, thiserror::Error)]
pub enum IdentityError {
    /// The file is there and is not a key of ours.
    #[error("{} is not {kind} key of localixd", .path.display())]
    NotAKey {
        /// The file.
        path: PathBuf,
        /// Which key it should hold, with its article.
        kind: &'static str,
    },
    /// It could not be read or written.
    #[error("{}: {source}", path.display())]
    Io {
        /// The file.
        path: PathBuf,
        /// What the system said.
        #[source]
        source: std::io::Error,
    },
    /// The system's random source failed.
    #[error("no key could be made: {0}")]
    Random(#[source] localixd_e2e::E2eError),
}

/// One kind of key file: its name, how it reads and writes, and how a new one is made.
struct Kind<T> {
    file: &'static str,
    said: &'static str,
    parse: fn(&[u8]) -> Option<T>,
    der: fn(&T) -> Vec<u8>,
    make: fn() -> Result<T, localixd_e2e::E2eError>,
}

const NOISE: Kind<KeyPair> = Kind {
    file: IDENTITY_FILE,
    said: "an X25519",
    parse: |der| KeyPair::from_pkcs8(der).ok(),
    der: |key| key.to_pkcs8().to_vec(),
    make: KeyPair::generate,
};

const DEVICE: Kind<DeviceKey> = Kind {
    file: DEVICE_FILE,
    said: "an Ed25519",
    parse: |der| DeviceKey::from_pkcs8(der).ok(),
    der: |key| key.to_pkcs8().to_vec(),
    make: DeviceKey::generate,
};

/// Where the Noise key lives in `home`.
#[must_use]
pub fn path(home: &Path) -> PathBuf {
    home.join(IDENTITY_FILE)
}

/// The Noise key in `home`, or `None` before the first `serve`. Blocking: callers off the async
/// threads run it on the blocking pool.
///
/// # Errors
/// [`IdentityError::NotAKey`] for a file that is not ours, [`IdentityError::Io`] when it cannot
/// be read.
pub fn read(home: &Path) -> Result<Option<KeyPair>, IdentityError> {
    read_kind(home, &NOISE)
}

/// The Noise key in `home`, made now when there is none yet.
///
/// # Errors
/// What [`read`] says, or [`IdentityError::Io`] when the new file cannot be written.
pub fn ensure(home: &Path) -> Result<KeyPair, IdentityError> {
    ensure_kind(home, &NOISE)
}

/// The device key in `home`, or `None` before the first `serve`.
///
/// # Errors
/// As [`read`].
pub fn read_device(home: &Path) -> Result<Option<DeviceKey>, IdentityError> {
    read_kind(home, &DEVICE)
}

/// The device key in `home`, made now when there is none yet.
///
/// # Errors
/// As [`ensure`].
pub fn ensure_device(home: &Path) -> Result<DeviceKey, IdentityError> {
    ensure_kind(home, &DEVICE)
}

/// `localixd identity`'s line for the Noise key: its fingerprint, four groups of four.
#[must_use]
pub fn fingerprint(identity: &KeyPair) -> String {
    Fingerprint::of(&identity.public()).to_string()
}

fn read_kind<T>(home: &Path, kind: &Kind<T>) -> Result<Option<T>, IdentityError> {
    let file = home.join(kind.file);
    let text = match std::fs::read_to_string(&file) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(source) => return Err(IdentityError::Io { path: file, source }),
    };
    let body: String = text
        .replace(BEGIN, "")
        .replace(END, "")
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect();
    decode(&body)
        .ok()
        .and_then(|der| (kind.parse)(&der))
        .map(Some)
        .ok_or(IdentityError::NotAKey {
            path: file,
            kind: kind.said,
        })
}

fn ensure_kind<T>(home: &Path, kind: &Kind<T>) -> Result<T, IdentityError> {
    if let Some(known) = read_kind(home, kind)? {
        return Ok(known);
    }
    let made = (kind.make)().map_err(IdentityError::Random)?;
    let file = home.join(kind.file);
    let text = pem(&(kind.der)(&made));
    localixd_fs::builds::replace_private(&file, text.as_bytes()).map_err(|error| {
        IdentityError::Io {
            path: file,
            source: std::io::Error::other(error.to_string()),
        }
    })?;
    Ok(made)
}

/// A key as its file holds it: PEM, the base64 in lines of 64.
fn pem(der: &[u8]) -> String {
    let encoded = encode(der);
    let mut text = String::with_capacity(encoded.len() + 64);
    text.push_str(BEGIN);
    text.push('\n');
    for line in encoded.as_bytes().chunks(64) {
        text.push_str(&String::from_utf8_lossy(line));
        text.push('\n');
    }
    text.push_str(END);
    text.push('\n');
    text
}

#[cfg(test)]
mod tests {
    use localixd_os::{Native, PrivateFiles as _};

    use super::*;

    #[test]
    fn each_key_is_made_once_and_read_back_as_it_was() {
        let home = tempfile::tempdir().unwrap();
        assert!(read(home.path()).unwrap().is_none());
        assert!(read_device(home.path()).unwrap().is_none());
        let made = ensure(home.path()).unwrap();
        assert_eq!(made.public(), ensure(home.path()).unwrap().public());
        let device = ensure_device(home.path()).unwrap();
        assert_eq!(device.id(), ensure_device(home.path()).unwrap().id());
        assert_eq!(device.id(), read_device(home.path()).unwrap().unwrap().id());
        for (name, lines) in [(IDENTITY_FILE, 3), (DEVICE_FILE, 3)] {
            let key = home.path().join(name);
            let text = std::fs::read_to_string(&key).unwrap();
            assert!(text.starts_with(BEGIN) && text.ends_with("-----END PRIVATE KEY-----\n"));
            assert_eq!(text.lines().count(), lines, "{name} is one line of base64");
            assert!(
                Native::is_private(&key),
                "{name}: {}",
                Native::describe(&key)
            );
        }
        assert_eq!(fingerprint(&made).len(), 19);
        assert_eq!(device.id().len(), 32);
    }

    #[test]
    fn a_file_that_is_not_a_key_is_said_with_its_path() {
        let home = tempfile::tempdir().unwrap();
        std::fs::write(path(home.path()), "-----BEGIN PRIVATE KEY-----\nAAAA\n").unwrap();
        let said = read(home.path()).unwrap_err().to_string();
        assert!(
            said.ends_with("identity.key is not an X25519 key of localixd"),
            "{said}"
        );
        // A Noise key where the device key goes is not one either.
        std::fs::copy(path(home.path()), home.path().join(DEVICE_FILE)).unwrap();
        let said = read_device(home.path()).unwrap_err().to_string();
        assert!(
            said.ends_with("device.key is not an Ed25519 key of localixd"),
            "{said}"
        );
    }
}
