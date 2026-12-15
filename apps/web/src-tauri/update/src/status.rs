//! Where the app's updates stand, as the page reads it (`update://state`), the same shape from
//! every system: the app's own version and its update (current, available, downloading, ready,
//! handed to the system's installer, or failed with why), how an update ready is finished (the
//! system's installer, or a restart into the new app), whether a phone's servers update on their
//! own (none where there are none), the last look for the manifest and why it failed.

use serde::Serialize;

use crate::manifest::AppRelease;
use crate::version::{below, newer};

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
        /// Its build's size in bytes.
        size: u64,
        /// Whether this app is below the lowest safe version.
        urgent: bool,
    },
    /// Its build is being downloaded.
    Downloading {
        /// Its version.
        to: String,
        /// The share downloaded, 0 to 1.
        done: f64,
    },
    /// Its build is downloaded and checked.
    Ready {
        /// Its version.
        to: String,
    },
    /// The system's installer was given it: the person confirms there.
    Asked {
        /// Its version.
        to: String,
    },
    /// The download, its check or the install failed.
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

/// How an update that is ready becomes the app that runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Finish {
    /// The system's installer takes it, and the person confirms there (Android).
    Installer,
    /// The app puts it in its own place and starts again as it (macOS).
    Restart,
}

/// Everything the page shows of updates.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UpdateView {
    /// The app's own version.
    pub version: String,
    /// The app's update.
    pub app: AppState,
    /// Whether a phone's servers bring updates in on their own; none where the app runs none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auto: Option<bool>,
    /// Whether a look for the manifest is under way.
    pub checking: bool,
    /// When the manifest was last read, in seconds since the epoch.
    pub checked: Option<u64>,
    /// Why the last look failed, when it did.
    pub error: Option<String>,
    /// Whether this build has a release key to check updates with.
    pub signed: bool,
    /// How an update that is ready is finished here.
    pub finish: Finish,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(version: &str, min: Option<&str>) -> AppRelease {
        AppRelease {
            version: version.to_owned(),
            code: None,
            url: "https://dl.localix.ai/x.zip".to_owned(),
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
    fn a_view_without_servers_says_no_auto_and_how_it_finishes() {
        let view = UpdateView {
            version: "0.1.0".to_owned(),
            app: AppState::Ready {
                to: "0.2.0".to_owned(),
            },
            auto: None,
            checking: false,
            checked: None,
            error: None,
            signed: true,
            finish: Finish::Restart,
        };
        let json = serde_json::to_string(&view).unwrap_or_default();
        assert!(!json.contains("auto"), "{json}");
        assert!(json.contains(r#""finish":"restart""#), "{json}");
    }
}
