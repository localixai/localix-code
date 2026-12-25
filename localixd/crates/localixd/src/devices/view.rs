//! What access says of every credential now: the grant of each device let in today, which device
//! each paired browser's key, each program's token and each Noise key of the account's trust log
//! is (`docs/trust.md`). Read whole and anew for each new connection (S1): each request to the TCP
//! port and each stream's handshake, so a revoke that returned refuses the next one.

use std::collections::BTreeMap;
use std::path::Path;

use localixd_config::json::DevicesFile;
use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ids::DeviceId;
use localixd_contracts::time::Date;

use super::{DEVICES_FILE, hex};
use crate::access::AccessFile;
use crate::boot::BootError;

/// Why a browser's key is not let in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum KeyRefusal {
    /// `devices.json` holds no such key: the browser must pair first.
    #[error("this browser's key is not paired")]
    UnknownKey,
    /// The key's device may do nothing now: not listed any more, expired, or an unknown profile.
    #[error("this browser's device is revoked")]
    Revoked,
}

/// Every device's grant and every paired browser's key, as the files say now.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct AccessView {
    /// The grant of each device let in today, `local` first (`AccessFile::grants`).
    pub grants: Vec<DeviceGrant>,
    /// The device of each browser's key, by the key's SHA-256 in hex.
    pub keys: BTreeMap<String, DeviceId>,
    /// The device of each program's token, by the token's SHA-256 in hex.
    pub tokens: BTreeMap<String, DeviceId>,
    /// The device of each Noise key of the account's trust log.
    pub account: BTreeMap<[u8; 32], DeviceId>,
    /// Whether `local` is let in: unlisted, or listed with a known profile and not expired
    /// (`grants` holds its grant either way, every capability refused when it is not).
    pub local_admitted: bool,
    /// The earliest last day of a device's access still to end: the grants change as it does.
    pub ends: Option<Date>,
}

impl AccessView {
    /// The grant of `device` when it may connect now: let in today and, but for
    /// `local`, still holding a token or a key.
    #[must_use]
    pub fn admitted(&self, device: &DeviceId) -> Option<DeviceGrant> {
        let grant = self.grants.iter().find(|grant| &grant.device == device)?;
        // This machine's browser comes through the socket as `local` does, a narrower `local`:
        // it holds while `local` would.
        let holds = if *device == DeviceId::local() || *device == DeviceId::browser() {
            self.local_admitted
        } else {
            (self.tokens.values())
                .chain(self.keys.values())
                .chain(self.account.values())
                .any(|each| each == device)
        };
        holds.then(|| grant.clone())
    }

    /// Every device's grant as the core is told it when access changed: [`AccessView::grants`],
    /// less `local` when it is not let in and `serve` closes its listeners' connections (stdio's
    /// `local`, `acp --embedded`, stays, every call refused). The one reading the watch and a
    /// revoke both tell, so neither leaves out a device the other keeps: a device of the account's
    /// trust log is in it, which `AccessFile::grants` alone does not hold.
    #[must_use]
    pub fn told(self, serve: bool) -> Vec<DeviceGrant> {
        let mut grants = self.grants;
        if serve && !self.local_admitted {
            grants.retain(|grant| grant.device != DeviceId::local());
        }
        grants
    }

    /// The grant of the device a static Noise key is: a device of the account's trust log, or a
    /// paired browser.
    ///
    /// # Errors
    /// [`KeyRefusal::UnknownKey`] for a key neither the log nor `devices.json` holds,
    /// [`KeyRefusal::Revoked`] for one whose device is not let in today.
    pub fn device_of(&self, key: &[u8; 32]) -> Result<DeviceGrant, KeyRefusal> {
        let device = (self.account.get(key))
            .or_else(|| self.keys.get(&hex::key_hash(key)))
            .ok_or(KeyRefusal::UnknownKey)?;
        self.grants
            .iter()
            .find(|grant| &grant.device == device)
            .cloned()
            .ok_or(KeyRefusal::Revoked)
    }
}

/// Reads `access.toml`, `devices.json` and the devices of the trust log kept in `home`
/// (blocking: callers use `spawn_blocking`). A trust log that does not read admits no device of
/// the account; the trust keeper says why. A device the log removed gets no grant.
///
/// # Errors
/// [`BootError::Read`] when a file cannot be read, [`BootError::Config`] when one does not
/// parse.
pub fn read_view(home: &Path, env: &BTreeMap<String, String>) -> Result<AccessView, BootError> {
    read_view_at(home, env, crate::clock::unix_millis())
}

/// [`read_view`] as of `millis` after the Unix epoch.
pub(crate) fn read_view_at(
    home: &Path,
    env: &BTreeMap<String, String>,
    millis: u64,
) -> Result<AccessView, BootError> {
    let access = AccessFile::read_at(home, env, millis)?;
    let local_admitted = access.grant(&DeviceId::local()).is_some();
    let mut grants = access.grants();
    let mut account = BTreeMap::new();
    let (known, removed) = crate::trust::known(home);
    for each in known.unwrap_or_default() {
        grants.retain(|grant| grant.device != each.device);
        if let Some(grant) = access.account_grant(&each.device, &each.name) {
            grants.push(grant);
        }
        // Its key names it even with no grant, so a revoked device is refused as revoked.
        account.insert(each.noise, each.device);
    }
    // A device the log removed is let in nowhere, its line in `access.toml` notwithstanding: the
    // relay cutting its sockets is never what revocation rests on.
    grants.retain(|grant| !removed.contains(&grant.device));
    let path = home.join(DEVICES_FILE);
    let file = match std::fs::read_to_string(&path) {
        Ok(text) => DevicesFile::parse(&text).map_err(|source| BootError::Config {
            path,
            source: Box::new(source),
        })?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => DevicesFile::default(),
        Err(source) => return Err(BootError::Read { path, source }),
    };
    let keys = file
        .keys
        .into_iter()
        .map(|(hash, entry)| (hash.as_str().to_owned(), entry.device))
        .collect();
    let tokens = file
        .tokens
        .into_iter()
        .map(|(hash, entry)| (hash.as_str().to_owned(), entry.device))
        .collect();
    Ok(AccessView {
        grants,
        keys,
        tokens,
        account,
        local_admitted,
        ends: access.next_expiry().cloned(),
    })
}

/// Every device let in as the daemon starts, with its grant: what a prompt kept from the last run
/// is decided on when it goes, its device not connected yet. A file that does not read is said in
/// the log, and lets nobody's go until it does (S1).
pub(crate) fn let_in(
    home: &Path,
    env: &BTreeMap<String, String>,
    log: crate::log::Logger,
) -> Vec<DeviceGrant> {
    read_view(home, env).map_or_else(
        |error| {
            log.write(
                &localixd_core::Log::new(localixd_core::Level::Warn, "access.unreadable")
                    .with("error", error),
            );
            Vec::new()
        },
        |view| view.told(true),
    )
}
