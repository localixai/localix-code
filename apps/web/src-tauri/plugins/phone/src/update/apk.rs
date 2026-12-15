//! The app's own update: the newer APK the manifest names, downloaded once into `u/apk/` (taken
//! up again where it stopped), never past its published size, checked against the SHA-256 the
//! signed manifest gives, then handed to Android's installer, where the person confirms. Android
//! installs it only over an app signed with the same key, and asks the person once to let this app
//! install apps.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tauri::Manager as _;

use super::manifest::{Manifest, Phone as _};
use super::status::AppState;
use super::store;
use super::updater::Updater;
use crate::local::bridge::Bridge;
use crate::local::fetch;
use crate::local::progress::per_mille;

fn folder(dir: &Path) -> PathBuf {
    dir.join("apk")
}

/// `state`, made ready when its APK is already downloaded and its digest is the manifest's; with no
/// update to offer, the downloads of earlier ones are removed.
pub fn ready_or(dir: &Path, manifest: Option<&Manifest>, state: AppState) -> AppState {
    let Some(manifest) = manifest else {
        return state;
    };
    let kept = |apk| matches!(fetch::kept(&apk, &folder(dir)), Ok(Some(_)));
    match state {
        AppState::Available { to, .. } if manifest.apk().is_some_and(kept) => {
            AppState::Ready { to }
        }
        AppState::Current => {
            drop(crate::local::servers::remove_tree(&folder(dir)));
            AppState::Current
        }
        other => other,
    }
}

/// The person's tap on the app's update: its download when it is not here, then the installer.
pub fn start(updater: &Arc<Updater>) {
    let state = updater.app_state();
    let (to, download) = match state {
        AppState::Available { to, .. } | AppState::Failed { to: Some(to), .. } => (to, true),
        AppState::Ready { to } | AppState::Asked { to } => (to, false),
        AppState::Current | AppState::Downloading { .. } | AppState::Failed { to: None, .. } => {
            return;
        }
    };
    let Some(apk) = store::manifest().and_then(|manifest| manifest.apk()) else {
        return;
    };
    if download {
        updater.set_app(AppState::Downloading {
            to: to.clone(),
            done: 0.0,
        });
    }
    let updater = Arc::clone(updater);
    std::thread::spawn(move || {
        let dir = folder(&updater.dir);
        let fetched = if download {
            drop(clear_others(&dir, apk.file()));
            let mut told = u32::MAX;
            fetch::fetch(&apk, &dir, &mut |have, of| {
                let mille = per_mille(have, of);
                if mille != told {
                    told = mille;
                    let done = f64::from(mille) / 1000.0;
                    updater.set_app(AppState::Downloading {
                        to: to.clone(),
                        done,
                    });
                }
            })
        } else {
            // Kept, but only while its digest is the manifest's: else it is gone, and said so.
            fetch::kept(&apk, &dir).and_then(|kept| {
                kept.ok_or_else(|| {
                    std::io::Error::other("the downloaded update changed; download it again")
                })
            })
        };
        let state = match fetched {
            Ok(path) => install(&updater, &path, &to),
            Err(error) => AppState::Failed {
                to: Some(to.clone()),
                why: error.to_string(),
            },
        };
        let asked = matches!(state, AppState::Asked { .. });
        updater.set_app(state);
        if asked {
            followed(&updater, to);
        }
    });
}

/// Hands the checked APK to Android's installer: asked when the person is shown its prompt.
fn install(updater: &Updater, path: &Path, to: &str) -> AppState {
    updater.set_app(AppState::Ready { to: to.to_owned() });
    let bridge = updater.app.state::<Bridge<tauri::Wry>>();
    match bridge.install_apk(&path.to_string_lossy()) {
        Ok(answer) if answer.status == "asked" || answer.status == "installed" => {
            AppState::Asked { to: to.to_owned() }
        }
        Ok(answer) => AppState::Failed {
            to: Some(to.to_owned()),
            why: answer
                .message
                .unwrap_or_else(|| "Android's installer did not take the update".to_owned()),
        },
        Err(error) => AppState::Failed {
            to: Some(to.to_owned()),
            why: error.to_string(),
        },
    }
}

/// Waits for what came of the installer's prompt: a person's Cancel or Android's refusal, which
/// may come long after the prompt closed (Play Protect's look), is failed with why, so the row
/// offers Retry; one installed restarts the app as the new one.
fn followed(updater: &Updater, to: String) {
    let bridge = updater.app.state::<Bridge<tauri::Wry>>();
    let why = match bridge.wait_install() {
        Ok(answer) if answer.status == "installed" => return,
        Ok(answer) => answer
            .message
            .unwrap_or_else(|| "Android's installer did not take the update".to_owned()),
        Err(error) => error.to_string(),
    };
    updater.set_app(AppState::Failed { to: Some(to), why });
}

/// Removes every file in `dir` but `keep` and its partial download.
fn clear_others(dir: &Path, keep: &str) -> std::io::Result<()> {
    let part = format!("{keep}.part");
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name();
        if name != keep && name.to_string_lossy() != part {
            crate::local::servers::remove_tree(&entry.path())?;
        }
    }
    Ok(())
}
