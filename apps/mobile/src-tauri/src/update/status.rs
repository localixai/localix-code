//! Where the app's updates stand, as the page reads it (`update://state`): the app's own version
//! and its update (current, available, downloading, ready to install, handed to Android's
//! installer, or failed with why), whether servers update on their own, the last look for the
//! manifest and why it failed; and the small record kept on disk between runs (`u/state.json`).

use std::fs;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::manifest::AppRelease;
use super::version::{below, newer};

/// The app's own update.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum AppState {
    /// No newer app is known.
    Current,
    /// A newer app is published.
    Available {
        /// Its version.
        to: String,
        /// Its APK's size in bytes.
        size: u64,
        /// Whether this app is below the lowest safe version.
        urgent: bool,
    },
    /// Its APK is being downloaded.
    Downloading {
        /// Its version.
        to: String,
        /// The share downloaded, 0 to 1.
        done: f64,
    },
    /// Its APK is downloaded and checked.
    Ready {
        /// Its version.
        to: String,
    },
    /// Android's installer was given it: the person confirms there.
    Asked {
        /// Its version.
        to: String,
    },
    /// The download, its check or the installer failed.
    Failed {
        /// Its version, when one was offered.
        #[serde(skip_serializing_if = "Option::is_none")]
        to: Option<String>,
        /// Why, in plain words.
        why: String,
    },
}

/// What the manifest says about this app at `current`: a newer one available, or current.
pub fn offered(current: &str, release: &AppRelease) -> AppState {
    if newer(&release.version, current) {
        AppState::Available {
            to: release.version.clone(),
            size: release.size,
            urgent: below(Some(current), release.min.as_deref()),
        }
    } else {
        AppState::Current
    }
}

/// Everything the page shows of updates.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UpdateView {
    /// The app's own version.
    pub version: String,
    /// The app's update.
    pub app: AppState,
    /// Whether servers bring updates in on their own.
    pub auto: bool,
    /// Whether a look for the manifest is under way.
    pub checking: bool,
    /// When the manifest was last read, in seconds since the epoch.
    pub checked: Option<u64>,
    /// Why the last look failed, when it did.
    pub error: Option<String>,
    /// Whether this build has a release key to check updates with.
    pub signed: bool,
}

/// What is kept between runs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Record {
    /// When the manifest was last read whole, in seconds since the epoch.
    #[serde(default)]
    pub checked: Option<u64>,
    /// Whether servers bring updates in on their own.
    #[serde(default = "on")]
    pub auto: bool,
}

const fn on() -> bool {
    true
}

impl Default for Record {
    fn default() -> Self {
        Self {
            checked: None,
            auto: true,
        }
    }
}

impl Record {
    /// The record in folder `dir`; the defaults when there is none or it does not read.
    pub fn read(dir: &Path) -> Self {
        fs::read_to_string(dir.join("state.json"))
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    /// Writes it whole into `dir`.
    pub fn write(&self, dir: &Path) -> io::Result<()> {
        fs::create_dir_all(dir)?;
        let aside = dir.join("state.json.part");
        fs::write(&aside, serde_json::to_vec(self).map_err(io::Error::other)?)?;
        fs::rename(aside, dir.join("state.json"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local::scratch::Scratch;

    fn release(version: &str, min: Option<&str>) -> AppRelease {
        AppRelease {
            version: version.to_owned(),
            code: 2000,
            url: "https://dl.localix.ai/x.apk".to_owned(),
            size: 9,
            sha256: "0".repeat(64),
            min: min.map(str::to_owned),
        }
    }

    #[test]
    fn a_newer_app_is_available_and_urgent_below_its_min() {
        assert_eq!(offered("0.1.0", &release("0.1.0", None)), AppState::Current);
        assert_eq!(offered("0.2.0", &release("0.1.0", None)), AppState::Current);
        assert_eq!(
            offered("0.1.0", &release("0.2.0", Some("0.1.5"))),
            AppState::Available {
                to: "0.2.0".to_owned(),
                size: 9,
                urgent: true
            }
        );
    }

    #[test]
    fn the_app_state_reads_as_its_kind() {
        let json = serde_json::to_string(&AppState::Downloading {
            to: "0.2.0".to_owned(),
            done: 0.5,
        });
        assert_eq!(
            json.ok().as_deref(),
            Some(r#"{"state":"downloading","to":"0.2.0","done":0.5}"#)
        );
    }

    #[test]
    fn the_record_keeps_automatic_on_by_default_and_reads_back() -> io::Result<()> {
        let scratch = Scratch::new("update-record")?;
        assert_eq!(Record::read(scratch.path()), Record::default());
        assert!(Record::default().auto);
        let record = Record {
            checked: Some(42),
            auto: false,
        };
        record.write(scratch.path())?;
        assert_eq!(Record::read(scratch.path()), record);
        fs::write(scratch.path().join("state.json"), "{}")?;
        assert!(
            Record::read(scratch.path()).auto,
            "a record without the setting keeps it on"
        );
        Ok(())
    }
}
