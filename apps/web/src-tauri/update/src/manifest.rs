//! The release's manifest, one for the product on every system: the newest app for each platform
//! (`apps`, keyed by [`crate::PLATFORMS`]' names: its version, where its build is, its size and
//! SHA-256, its lowest safe version `min`, and for Android its version code), the pins a phone's
//! server is made from (Ubuntu, Node.js, localixd), the revision of the server's system packages
//! and the agents' versions. An urgent patch is a raised `min`.
//!
//! It is taken only whole: signed by the release key ([`crate::sshsig`]), of a format this app
//! reads, with every download's digest and address whole, and never older than the one already
//! held (its `serial` only grows), so an old manifest cannot be played back. A platform it names
//! no app for is simply offered nothing.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::download::Download;
use crate::sshsig::{self, NAMESPACE};
use crate::version::Version;

/// The format this app reads: 2 has an app per platform.
pub const FORMAT: u32 = 2;

/// The platform whose app carries a version code.
const ANDROID: &str = "android";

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

/// The app's newest release for one platform.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppRelease {
    /// Its version.
    pub version: String,
    /// Android's version code (`versionCode`), which only grows; none elsewhere.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub code: Option<u64>,
    /// Where its build is: an APK, a zipped `.app`.
    pub url: String,
    /// The build's size in bytes.
    pub size: u64,
    /// The build's SHA-256.
    pub sha256: String,
    /// The lowest safe version of the app, when there is one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<String>,
}

impl AppRelease {
    /// Its build as a download, checked like the others.
    pub fn download(&self) -> Download {
        Download {
            version: self.version.clone().into(),
            url: self.url.clone().into(),
            sha256: self.sha256.clone().into(),
            size: self.size,
        }
    }
}

/// The manifest, read and checked.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Manifest {
    /// Its format.
    pub format: u32,
    /// Its number: each release's is higher than the last.
    pub serial: u64,
    /// The app for each platform it is published for.
    pub apps: BTreeMap<String, AppRelease>,
    /// Ubuntu's base system, for a phone's servers.
    pub ubuntu: Pinned,
    /// Node.js, for a phone's servers.
    pub node: Pinned,
    /// localixd, for a phone's servers.
    pub localixd: Pinned,
    /// The revision of a server's system packages.
    pub system: Revision,
    /// The agents' versions by their key (`claude`, `codex`, `llx`), where known.
    #[serde(default)]
    pub agents: BTreeMap<String, Revision>,
}

impl Manifest {
    /// The app published for `platform`, if one is.
    pub fn app(&self, platform: &str) -> Option<&AppRelease> {
        self.apps.get(platform)
    }

    /// Why it may not be taken, if it may not.
    fn fault(&self, plain_http: bool) -> Option<String> {
        if self.format != FORMAT {
            return Some(format!(
                "the manifest is of format {}, which this app does not read; a newer app does",
                self.format
            ));
        }
        if self.apps.is_empty() {
            return Some("the manifest names no app".to_owned());
        }
        if self.apps.get(ANDROID).is_some_and(|app| app.code.is_none()) {
            return Some("the manifest's Android app has no version code".to_owned());
        }
        let apps = self.apps.values().map(AppRelease::download);
        let layers = [&self.ubuntu, &self.node, &self.localixd].map(|p| p.download.clone());
        let mut downloads = apps.chain(layers);
        if let Some(fault) = downloads.find_map(|d| d.fault(plain_http)) {
            return Some(fault);
        }
        let revisions = std::iter::once(&self.system).chain(self.agents.values());
        let app_mins = self.apps.values().map(|app| app.min.as_ref());
        let mins = [&self.ubuntu.min, &self.node.min, &self.localixd.min];
        let mut words = revisions
            .flat_map(|r| [Some(&r.version), r.min.as_ref()])
            .chain(app_mins)
            .chain(mins.into_iter().map(Option::as_ref))
            .flatten();
        words
            .find(|word| Version::parse(word).is_none())
            .map(|word| format!("the manifest names a version that does not read: {word}"))
    }
}

/// Reads `bytes` as a manifest when `sig` is the release key's signature of them under the app's
/// namespace and it is whole; `held` is the serial of the one already held, which it must not be
/// older than.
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
        return Err("the manifest is older than the one this app has".to_owned());
    }
    Ok(manifest)
}

#[cfg(test)]
#[path = "manifest_tests.rs"]
mod tests;
