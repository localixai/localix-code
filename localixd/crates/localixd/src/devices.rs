//! What `localixd devices` and the devices calls do to the home's files: `access.toml` for what a
//! device may do, `devices.json` for the hash of its token or its browser's key. A running daemon
//! sees each change by its watch, and a revoke made through it at once ([`DevicesKeeper`]).
//!
//! Every function here is blocking (files): an async caller runs it with `spawn_blocking`.

mod by_account;
mod change;
mod edit;
mod enrol;
mod grants;
mod hex;
mod keeper;
mod lift;
mod list;
mod lock;
mod roles;
mod rule;
#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests;
mod view;

use std::path::{Path, PathBuf};

use localixd_config::ConfigError;
use localixd_config::access::{AccessConfig, BuiltIn};
use localixd_config::json::DevicesFile;
use localixd_contracts::time::Timestamp;
use localixd_fs::builds::{Unpacked, replace_private};

pub use by_account::admit_by_account;
pub(crate) use by_account::{is_by_account, revoked_words};
pub use change::{add_browser, revoke_device};
pub use edit::{Added, add_device, set_device};
pub use enrol::{NotEnrolled, enrol};
pub use keeper::{DevicesKeeper, DevicesLink};
pub use list::{DeviceLine, device_lines, list_devices};
pub(crate) use roles::forget_roles;
pub use roles::{ROLES_MIGRATED, grant_joined, migrate_at_start, migrate_roles, set_role};
pub(crate) use rule::capabilities_of;
pub use rule::{allow_asked, capability_name, rule_device};
pub use view::{AccessView, KeyRefusal, read_view};
pub(crate) use view::{let_in, read_view_at};

pub(crate) use localixd_contracts::wire::base64::encode_url as base64url;
pub(crate) use localixd_contracts::wire::hex::encode as encode_hex;
pub(crate) use localixd_trust::unhex as decode_key;

use crate::access::ACCESS_FILE;
use lock::Changing;

/// `devices.json`'s name in the daemon's folder.
pub const DEVICES_FILE: &str = "devices.json";

/// Why a change to the devices did not happen.
#[derive(Debug, thiserror::Error)]
pub enum DevicesError {
    /// A file could not be read.
    #[error("{}: {source}", path.display())]
    Read {
        /// The file.
        path: PathBuf,
        /// What the system said.
        #[source]
        source: std::io::Error,
    },
    /// A file says something the daemon does not take.
    #[error("{}: {source}", path.display())]
    Config {
        /// The file.
        path: PathBuf,
        /// What is wrong (boxed: it is large, and an error is passed up by value).
        #[source]
        source: Box<ConfigError>,
    },
    /// A file could not be written.
    #[error("{}: {source}", path.display())]
    Write {
        /// The file.
        path: PathBuf,
        /// What went wrong.
        #[source]
        source: Unpacked,
    },
    /// The files' lock could not be taken, so nothing was changed.
    #[error("{}: {source}", path.display())]
    Lock {
        /// The locked file.
        path: PathBuf,
        /// What the system said.
        #[source]
        source: std::io::Error,
    },
    /// The person's or the caller's mistake (an unknown device or profile, `local`), said as it
    /// is.
    #[error("{0}")]
    Refused(String),
    /// A value of the files that the wire's types do not take (a bug, or a file edited by hand).
    #[error("a device's row: {0}")]
    Row(#[from] localixd_contracts::wire::WireError),
}

impl DevicesError {
    /// Its kind and its cause, without the file's path: what a log line may hold (S7), as the
    /// path names the person's home.
    pub(crate) fn unpathed(&self) -> (&'static str, String) {
        match self {
            Self::Read { source, .. } => ("read", source.to_string()),
            Self::Config { source, .. } => ("config", source.to_string()),
            Self::Write { source, .. } => ("write", source.to_string()),
            Self::Lock { source, .. } => ("lock", source.to_string()),
            Self::Refused(said) => ("refused", said.clone()),
            Self::Row(error) => ("row", error.to_string()),
        }
    }
}

/// The caller's mistake, or a value the files do not take, said as it is.
fn refused(why: impl std::fmt::Display) -> DevicesError {
    DevicesError::Refused(why.to_string())
}

/// A file's text; an absent file is the empty text.
fn read_text(path: &Path) -> Result<String, DevicesError> {
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(text),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(source) => Err(DevicesError::Read {
            path: path.to_owned(),
            source,
        }),
    }
}

/// `access.toml`'s text and what it says.
fn read_access(home: &Path) -> Result<(String, AccessConfig), DevicesError> {
    let path = home.join(ACCESS_FILE);
    let text = read_text(&path)?;
    let config = AccessConfig::parse(&text).map_err(|source| DevicesError::Config {
        path,
        source: Box::new(source),
    })?;
    Ok((text, config))
}

/// What `access.toml` says now; an absent file lists no device.
pub(crate) fn read_config(home: &Path) -> Result<AccessConfig, DevicesError> {
    read_access(home).map(|(_, config)| config)
}

/// `devices.json`; an absent file holds no device.
fn read_devices(home: &Path) -> Result<DevicesFile, DevicesError> {
    let path = home.join(DEVICES_FILE);
    let text = read_text(&path)?;
    if text.is_empty() {
        return Ok(DevicesFile::default());
    }
    DevicesFile::parse(&text).map_err(|source| DevicesError::Config {
        path,
        source: Box::new(source),
    })
}

/// Writes `text` over the file `name` of the home being changed, private and whole (S4).
fn write(files: &Changing<'_>, name: &str, text: &str) -> Result<(), DevicesError> {
    let path = files.home().join(name);
    replace_private(&path, text.as_bytes()).map_err(|source| DevicesError::Write { path, source })
}

fn write_devices(files: &Changing<'_>, file: &DevicesFile) -> Result<(), DevicesError> {
    let path = files.home().join(DEVICES_FILE);
    let text = file.print().map_err(|source| DevicesError::Config {
        path,
        source: Box::new(source),
    })?;
    write(files, DEVICES_FILE, &text)
}

/// The profiles `access.toml` can grant: the built-in ones in their order, then the person's
/// (a revoked device's word is none, even where the file defines it).
fn profile_names(config: &AccessConfig) -> Vec<String> {
    let mut names: Vec<String> = BuiltIn::ALL
        .iter()
        .map(|each| each.name().to_owned())
        .collect();
    for name in config.profiles.keys() {
        if BuiltIn::named(name.as_str()).is_none() && !name.is_revoked() {
            names.push(name.as_str().to_owned());
        }
    }
    names
}

/// Whether `access.toml` can grant `profile`: a built-in one or one it defines, never a revoked
/// device's word (`localixd devices revoke` writes it, nothing grants it).
#[must_use]
pub fn has_profile(config: &AccessConfig, profile: &str) -> bool {
    profile_names(config).iter().any(|name| name == profile)
}

/// Refuses a profile `access.toml` cannot grant.
fn check_profile(config: &AccessConfig, profile: &str) -> Result<(), DevicesError> {
    if has_profile(config, profile) {
        return Ok(());
    }
    let names = profile_names(config).join(", ");
    Err(refused(format!("no profile {profile}; one of {names}")))
}

/// The moment a device is made.
fn now() -> Result<Timestamp, DevicesError> {
    crate::clock::wall().ok_or_else(|| refused("the clock is past 9999"))
}
