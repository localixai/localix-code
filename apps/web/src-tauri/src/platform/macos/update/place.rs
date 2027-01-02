//! Where this app is on the Mac, whether it is one the app itself replaces, whose app a bundle is,
//! and the update put in its place whole: the old bundle moved aside and the new one moved in
//! (the old back if that fails), then the app started again as the new one once this process
//! has ended, by a shell of its own that outlives it.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use localix_code_update::trust::TEST_BUILD;

use super::stage::run;

/// The Apple Developer team that signs the lab's Mac apps.
const TEAM_ID: &str = "64V3JT9A64";

/// What the app says of a build it does not replace.
const NOT_A_RELEASE: &str = "This build is not a release: it is updated the way it was made.";

/// The bundle `exe` is the program of: `<x>.app/Contents/MacOS/<exe>`.
pub(crate) fn bundle_of(exe: &Path) -> Option<&Path> {
    let mut up = exe.ancestors().skip(1);
    let (macos, contents, app) = (up.next()?, up.next()?, up.next()?);
    let named = |dir: &Path, name: &str| dir.file_name().is_some_and(|file| file == name);
    (named(macos, "MacOS")
        && named(contents, "Contents")
        && app.extension().is_some_and(|ext| ext == "app"))
    .then_some(app)
}

/// Whether a release made `app`: it carries the ticket Apple gave it (a release is not published
/// without one, `release.yml`), which a build made on a person's own Mac never has. Read by one
/// look at the disk, so it is known before anything is offered; what an update is put in the
/// place of is still held to [`trusted`].
pub(crate) fn released(app: &Path) -> bool {
    TEST_BUILD || app.join("Contents/CodeResources").is_file()
}

/// The bundle this program runs from; none, it is in no bundle.
pub(crate) fn here() -> Option<PathBuf> {
    let exe = std::env::current_exe().and_then(std::fs::canonicalize);
    Some(bundle_of(&exe.ok()?)?.to_path_buf())
}

/// Whether this app takes the releases' updates: one a release made.
pub(crate) fn takes_updates() -> bool {
    here().is_some_and(|app| released(&app))
}

/// Whether `app` is in a place that does not last: a mounted disk image, or where the system moves
/// a downloaded app it does not trust yet. Another disk of the person's, which may be written, is
/// a place as good as any.
pub(crate) fn temporary(app: &Path) -> bool {
    let image = || app.starts_with("/Volumes") && !app.parent().is_some_and(writable);
    app.components()
        .any(|part| part.as_os_str() == "AppTranslocation")
        || image()
}

/// Whether the person may write in `dir`: a file of the app's own made there and removed.
pub(crate) fn writable(dir: &Path) -> bool {
    let probe = dir.join(format!(".localix-code-update-{}", std::process::id()));
    let made = std::fs::write(&probe, b"").is_ok();
    let _ = std::fs::remove_file(&probe);
    made
}

/// Where this app is, or why it does not replace itself: no bundle, a place that does not last
/// or cannot be written, or (in a release build) an app no release made.
pub(crate) fn of_this_app() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|_unknown| NOT_A_RELEASE)?;
    let exe = std::fs::canonicalize(&exe).unwrap_or(exe);
    let app = bundle_of(&exe).ok_or(NOT_A_RELEASE)?.to_path_buf();
    if temporary(&app) {
        return Err(
            "Move Localix Code to Applications first: it runs from a place that does not last."
                .into(),
        );
    }
    if !app.parent().is_some_and(writable) {
        return Err(format!(
            "Localix Code cannot replace itself in {}: you may not write there.",
            app.parent().unwrap_or(&app).display()
        ));
    }
    // A build made on this Mac is signed by no one: a release never replaces it. A dev build's
    // apps are all such builds, and its updates are its own Mac's.
    if !TEST_BUILD {
        trusted(&app).map_err(|_unsigned| NOT_A_RELEASE)?;
    }
    Ok(app)
}

/// Whether `app` is whole and whose it is. A release's: signed by the lab's team and notarized
/// by Apple. A dev build's: its signature whole (ad hoc), since its Mac signs with no team; what
/// it is was already held to the test key's signed digest.
pub(crate) fn trusted(app: &Path) -> Result<(), String> {
    let team = format!("-R=anchor apple generic and certificate leaf[subject.OU] = \"{TEAM_ID}\"");
    let mut verify: Vec<&std::ffi::OsStr> =
        vec!["--verify".as_ref(), "--deep".as_ref(), "--strict".as_ref()];
    if !TEST_BUILD {
        verify.push(team.as_ref());
    }
    verify.push(app.as_os_str());
    let checked = run("/usr/bin/codesign", &verify).and_then(|()| {
        if TEST_BUILD {
            return Ok(());
        }
        let assess = ["--assess".as_ref(), "--type".as_ref(), "execute".as_ref()];
        run(
            "/usr/sbin/spctl",
            &[&assess[..], &[app.as_os_str()]].concat(),
        )
    });
    checked.map_err(|why| format!("it is not signed as Localix Code is ({why})"))
}

/// Where what `place` held waits, beside it, until the new app runs.
pub(crate) fn aside(place: &Path) -> PathBuf {
    let mut name = place.file_name().unwrap_or_default().to_os_string();
    name.push(".old");
    place.with_file_name(name)
}

/// A file or a folder removed.
pub(crate) fn remove(path: &Path) -> std::io::Result<()> {
    match std::fs::symlink_metadata(path)?.is_dir() {
        true => std::fs::remove_dir_all(path),
        false => std::fs::remove_file(path),
    }
}

/// `staged` put at `place`: what was there, if anything, is moved [`aside`], and comes back if the
/// new one cannot be moved in. `staged` is first brought beside `place` (copied, where it lies on
/// another volume), so the two moves that matter are within one folder.
pub(crate) fn swap(staged: &Path, place: &Path) -> Result<(), String> {
    let mut name = place.file_name().unwrap_or_default().to_os_string();
    name.push(".new");
    let beside = place.with_file_name(name);
    let _ = remove(&beside);
    if std::fs::rename(staged, &beside).is_err() {
        let copy = ["-a".as_ref(), staged.as_os_str(), beside.as_os_str()];
        run("/bin/cp", &copy).map_err(|why| {
            let _ = remove(&beside);
            format!("the update could not be put beside the app ({why})")
        })?;
    }
    let old = aside(place);
    let _ = remove(&old);
    let failed = |why: std::io::Error| {
        let _ = remove(&beside);
        format!("{} could not be replaced: {why}", place.display())
    };
    if place.exists() {
        std::fs::rename(place, &old).map_err(failed)?;
    }
    std::fs::rename(&beside, place).map_err(|why| {
        let _ = std::fs::rename(&old, place);
        failed(why)
    })
}

/// The app put in place, to be started again.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Again {
    /// Where the app is.
    pub(crate) place: PathBuf,
    /// Where the app it replaced waits, to be removed once this process ended.
    pub(crate) old: PathBuf,
}

impl Again {
    /// What waits for this process to end, opens the new app and removes the old one; a new app
    /// that does not open gives its place back to the old, which opens as it did. Run as the
    /// app ends.
    pub(crate) fn start(&self) -> Result<(), String> {
        use std::os::unix::process::CommandExt;
        let open = r#"if /usr/bin/open -n "$3"; then rm -rf "$2"; else rm -rf "$3"; mv "$2" "$3"; exec /usr/bin/open -n "$3"; fi"#;
        let script = format!(r#"while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; {open}"#);
        Command::new("/bin/sh")
            .args(["-c", &script, "localix-code-update"])
            .arg(std::process::id().to_string())
            .arg(&self.old)
            .arg(&self.place)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .process_group(0)
            .spawn()
            .map(|_| ())
            .map_err(|why| format!("Localix Code was updated; open it again ({why})."))
    }
}

#[cfg(test)]
#[path = "place_tests.rs"]
mod tests;
