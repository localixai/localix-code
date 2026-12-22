//! Which build each harness is: a stamp of the files its launch runs, its own program and script
//! and the ones its variables point at (`bind`: an adapter runs the person's own agent). An agent
//! upgraded in place keeps its path, and its adapter's version, but not its file, so the core
//! sees by the stamp that what it learned, and the process that runs, are of an older build. A
//! stamp is of where the file really is, its size and its time, not of its number on the disk: the
//! same build copied over itself (a package put in again) is no upgrade and stops nothing. The
//! place is held as a hash, never as a path: the stamp is kept in the store.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use localixd_config::resolve::{HarnessState, ResolvedHarness};
use localixd_files::bounded::READ_DEADLINE;
use sha2::{Digest as _, Sha256};

/// Stamps every harness that can run here; one whose files are not read in time has no stamp.
pub(super) async fn stamp_builds(
    resolved: &mut [ResolvedHarness],
    found: &BTreeMap<String, String>,
) {
    for harness in resolved {
        if !matches!(
            harness.state,
            HarnessState::Ready | HarnessState::Outdated { .. }
        ) {
            continue;
        }
        let files = files_of(harness, found);
        let read = move || Ok(stamp(&files));
        harness.build = (localixd_fs::bounded(READ_DEADLINE, read).await.ok()).flatten();
    }
}

/// The absolute paths `harness`'s launch names, in order: its argv (a bare program where it was
/// found) and the variables its definition sets.
fn files_of(harness: &ResolvedHarness, found: &BTreeMap<String, String>) -> Vec<PathBuf> {
    let argv = (harness.argv.args().iter()).map(localixd_harness::definition::Arg::as_str);
    argv.map(|arg| found.get(arg).map_or(arg, String::as_str))
        .chain(harness.set_env.values().map(String::as_str))
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .collect()
}

/// The stamp of `files`, links followed; what is no file (a folder a variable names) is not in
/// it, and none is a file there is none.
fn stamp(files: &[PathBuf]) -> Option<String> {
    let stamps: Vec<String> = files.iter().filter_map(|file| stamp_of(file)).collect();
    (!stamps.is_empty()).then(|| stamps.join(","))
}

fn stamp_of(file: &Path) -> Option<String> {
    let real = std::fs::canonicalize(file).ok()?;
    let meta = std::fs::metadata(&real)
        .ok()
        .filter(std::fs::Metadata::is_file)?;
    let place = Sha256::digest(real.as_os_str().as_encoded_bytes());
    let place = place
        .iter()
        .take(8)
        .fold(0_u64, |sum, byte| (sum << 8) | u64::from(*byte));
    let modified = (meta.modified().ok())
        .and_then(|at| at.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map_or(0, |since| since.as_millis());
    Some(format!("{place:x}-{}-{modified}", meta.len()))
}

#[cfg(test)]
mod tests {
    use super::stamp;

    #[test]
    fn a_file_replaced_under_the_same_path_is_another_build() {
        let folder = tempfile::tempdir().unwrap();
        let agent = folder.path().join("agent");
        std::fs::write(&agent, "one").unwrap();
        let files = [agent.clone(), folder.path().to_path_buf()];
        let first = stamp(&files);
        assert!(first.is_some());
        assert_eq!(stamp(&files), first, "the same while nothing changed");
        // As an installer does it: a new file moved over the old one.
        let next = folder.path().join("next");
        std::fs::write(&next, "two, longer").unwrap();
        std::fs::rename(&next, &agent).unwrap();
        assert_ne!(stamp(&files), first);
        assert_eq!(stamp(&[folder.path().join("none")]), None);
    }

    #[test]
    fn the_same_build_put_in_again_is_the_same_one() {
        let folder = tempfile::tempdir().unwrap();
        let agent = folder.path().join("agent");
        std::fs::write(&agent, "one").unwrap();
        let first = stamp(std::slice::from_ref(&agent));
        let built = std::fs::metadata(&agent).unwrap().modified().unwrap();
        let copy = folder.path().join("copy");
        std::fs::write(&copy, "one").unwrap();
        let file = std::fs::File::options().write(true).open(&copy).unwrap();
        file.set_modified(built).unwrap();
        drop(file);
        std::fs::rename(&copy, &agent).unwrap();
        assert_eq!(stamp(&[agent]), first);
    }

    /// A version in a folder of its own, a link pointed at it, and both files of one size and
    /// time, as reproducible packages are.
    #[cfg(unix)]
    #[test]
    fn a_link_pointed_at_another_version_is_another_build() {
        let folder = tempfile::tempdir().unwrap();
        let link = folder.path().join("agent");
        let time = std::time::SystemTime::UNIX_EPOCH;
        let stamps = ["1", "2"].map(|version| {
            let file = folder.path().join(version);
            std::fs::write(&file, version).unwrap();
            let opened = std::fs::File::options().write(true).open(&file).unwrap();
            opened.set_modified(time).unwrap();
            let _absent = std::fs::remove_file(&link);
            std::os::unix::fs::symlink(&file, &link).unwrap();
            stamp(std::slice::from_ref(&link))
        });
        assert!(stamps[0].is_some());
        assert_ne!(stamps[0], stamps[1]);
    }
}
