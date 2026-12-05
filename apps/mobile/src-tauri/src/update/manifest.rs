//! The release's manifest: what the newest app is (its version, its Android version code, where its
//! APK is, its size and SHA-256), the pins a server's system is made from (Ubuntu, Node.js,
//! localixd), the revision of the system's packages, the agents' versions, and for each layer
//! `min`, the lowest version that is still safe: an urgent patch is a raised `min`.
//!
//! It is taken only whole: signed by the release key ([`super::sshsig`]), of a format this app
//! reads, with every download's digest and address whole, and never older than the one the phone
//! already holds (its `serial` only grows), so an old manifest cannot be played back.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::sshsig::{self, NAMESPACE};
use super::version::Version;
use crate::local::pins::{Download, Pins};

/// The format this app reads.
pub const FORMAT: u32 = 1;

/// A pinned layer: its download and the lowest safe version.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pinned {
    /// The download.
    #[serde(flatten)]
    pub download: Download,
    /// The lowest safe version, when there is one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<String>,
}

/// A layer known by its version alone: the system's packages, an agent.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Revision {
    /// The newest version.
    pub version: String,
    /// The lowest safe version, when there is one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<String>,
}

/// The app's newest release.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppRelease {
    /// Its version (`versionName`).
    pub version: String,
    /// Its Android version code (`versionCode`), which only grows.
    pub code: u64,
    /// Where its APK is.
    pub url: String,
    /// The APK's size in bytes.
    pub size: u64,
    /// The APK's SHA-256.
    pub sha256: String,
    /// The lowest safe version of the app, when there is one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<String>,
}

/// The manifest, read and checked.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Manifest {
    /// Its format.
    pub format: u32,
    /// Its number: each release's is higher than the last.
    pub serial: u64,
    /// The app.
    pub app: AppRelease,
    /// Ubuntu's base system.
    pub ubuntu: Pinned,
    /// Node.js.
    pub node: Pinned,
    /// localixd.
    pub localixd: Pinned,
    /// The revision of the system's packages.
    pub system: Revision,
    /// The agents' versions by their key (`claude`, `codex`, `llx`), where known.
    #[serde(default)]
    pub agents: BTreeMap<String, Revision>,
}

impl Manifest {
    /// The pins it offers for a server's system.
    pub fn pins(&self) -> Pins {
        Pins {
            ubuntu: self.ubuntu.download.clone(),
            node: self.node.download.clone(),
            localixd: self.localixd.download.clone(),
            system: self.system.version.clone().into(),
        }
    }

    /// The APK as a download, checked like the others.
    pub fn apk(&self) -> Download {
        Download {
            version: self.app.version.clone().into(),
            url: self.app.url.clone().into(),
            sha256: self.app.sha256.clone().into(),
            size: self.app.size,
        }
    }

    /// Why it may not be taken, if it may not.
    fn fault(&self, plain_http: bool) -> Option<String> {
        if self.format != FORMAT {
            return Some(format!(
                "the manifest is of format {}, which this app does not read; a newer app does",
                self.format
            ));
        }
        let apk = self.apk();
        let downloads = [
            &apk,
            &self.ubuntu.download,
            &self.node.download,
            &self.localixd.download,
        ];
        if let Some(fault) = downloads.iter().find_map(|d| d.fault(plain_http)) {
            return Some(fault);
        }
        let revisions = std::iter::once(&self.system).chain(self.agents.values());
        let mins = [
            &self.app.min,
            &self.ubuntu.min,
            &self.node.min,
            &self.localixd.min,
        ];
        let mut words = revisions
            .flat_map(|r| [Some(&r.version), r.min.as_ref()])
            .chain(mins.into_iter().map(Option::as_ref))
            .flatten();
        words
            .find(|word| Version::parse(word).is_none())
            .map(|word| format!("the manifest names a version that does not read: {word}"))
    }
}

/// Reads `bytes` as a manifest when `sig` is the release key's signature of them under the app's
/// namespace and it is whole; `held` is the serial of the one the phone has, which it must not
/// be older than.
pub fn decode(
    bytes: &[u8],
    sig: &str,
    key: &str,
    plain_http: bool,
    held: Option<u64>,
) -> Result<Manifest, String> {
    if key.trim().is_empty() {
        return Err("this build has no release key, so it takes no update".to_owned());
    }
    let trusted = sshsig::public_key(key)?;
    sshsig::verify(bytes, sig, &trusted, NAMESPACE)?;
    let manifest: Manifest = serde_json::from_slice(bytes)
        .map_err(|error| format!("the manifest does not read: {error}"))?;
    if let Some(fault) = manifest.fault(plain_http) {
        return Err(fault);
    }
    if held.is_some_and(|held| manifest.serial < held) {
        return Err("the manifest is older than the one this phone has".to_owned());
    }
    Ok(manifest)
}

#[cfg(test)]
#[path = "manifest_tests.rs"]
pub(crate) mod tests;
