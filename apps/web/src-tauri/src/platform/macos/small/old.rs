//! Localix Wing as it was until 0.22: a program of its own inside Localix Code's bundle, which ran on when that was replaced, and
//! a folder of small files the two spoke by. As a later Localix Code starts, that program is told to end, and the folder goes.

use std::path::{Path, PathBuf};

use localix_macos::{apps, signals};
use tauri::{AppHandle, Manager as _};

/// The id of its bundle.
const ID: &str = "ai.localix.wing";
/// The name its orders were posted under, and the one that ends it.
const ORDERS: &str = "ai.localix.wing.order";
const QUIT: &str = "quit";

/// Ends the one that runs, and removes its folder once it has written its last there.
pub(super) fn ends(app: &AppHandle) {
    let folder = match app.path().data_dir() {
        Ok(data) => folder(&data),
        Err(why) => return eprintln!("Localix Wing: no folder of the app's: {why}"),
    };
    if !apps::runs(ID) {
        return clears(&folder);
    }
    apps::follow_ended(ID, Box::new(move || clears(&folder)));
    signals::post(ORDERS, QUIT);
}

/// Where the files lay in `data`, the person's folder of what apps keep.
fn folder(data: &Path) -> PathBuf {
    data.join("ai.localix.code").join("wing")
}

/// Removes `folder` with what is in it; nothing where it is none, or a link to one.
fn clears(folder: &Path) {
    if !std::fs::symlink_metadata(folder).is_ok_and(|there| there.is_dir()) {
        return;
    }
    if let Err(why) = std::fs::remove_dir_all(folder) {
        eprintln!("Localix Wing: {} stays: {why}", folder.display());
    }
}

#[cfg(test)]
mod tests {
    use super::{clears, folder};
    use std::fs;

    #[test]
    fn its_own_folder_goes_and_nothing_beside_it() -> std::io::Result<()> {
        let data = std::env::temp_dir().join(format!("lx-old-wing-{}", std::process::id()));
        let old = folder(&data);
        assert!(old.ends_with("ai.localix.code/wing"));
        fs::create_dir_all(&old)?;
        fs::write(old.join("told.json"), "{}")?;
        let kept = data.join("ai.localix.code/window.json");
        fs::write(&kept, "{}")?;
        clears(&old);
        assert!(!old.exists() && kept.exists());
        // Gone already, and a link in its place: what that leads to is somebody's.
        clears(&old);
        std::os::unix::fs::symlink(data.join("ai.localix.code"), &old)?;
        clears(&old);
        assert!(kept.exists());
        fs::remove_dir_all(data)
    }
}
