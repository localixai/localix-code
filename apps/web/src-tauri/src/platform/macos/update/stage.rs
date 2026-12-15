//! The app's update made ready on this Mac, from the manifest's `darwin-*` entry: the zipped
//! bundle fetched (never past its published size) and held to the SHA-256 the signed manifest
//! gives, its names read before a file of it is written (none from the root, none a step up),
//! unpacked by `ditto`, and the bundle in it held to what the manifest says it is (the app's
//! identifier and the version offered) and to whose app it is ([`super::place::trusted`]).
//! Nothing of it is trusted until all of that holds; what fails leaves nothing behind.

use std::io::Read as _;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use localix_code_update::manifest::AppRelease;
use sha2::{Digest, Sha256};

use crate::platform::macos::keeper::fetch::{self, Reach};
use crate::platform::macos::keeper::run::{within, within_into};

/// The bundle a Mac release's archive holds, and the identifier it must carry.
pub(crate) const BUNDLE: &str = "Localix Code.app";
pub(crate) const IDENTIFIER: &str = "ai.localix.code";

/// How long the archive may take to come, and a tool (unpacking, a check) to run.
const ARCHIVE_MOST: Duration = Duration::from_secs(30 * 60);
pub(crate) const TOOL_MOST: Duration = Duration::from_secs(5 * 60);

/// The SHA-256 of `file`, as lower-case hex.
pub(crate) fn sha256(file: &Path) -> Result<String, String> {
    let failed = |why: std::io::Error| format!("{}: {why}", file.display());
    let mut read = std::fs::File::open(file).map_err(failed)?;
    let mut hasher = Sha256::new();
    let mut part = vec![0; 1 << 16];
    loop {
        match read.read(&mut part).map_err(failed)? {
            0 => break,
            got => hasher.update(&part[..got]),
        }
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect())
}

/// `program` with `args`, within [`TOOL_MOST`].
pub(crate) fn run(program: &str, args: &[&std::ffi::OsStr]) -> Result<(), String> {
    let mut command = Command::new(program);
    command.args(args);
    within(command, TOOL_MOST, &|| {})
}

/// Where an update is made ready under the updater's folder `dir`.
pub(crate) fn staging(dir: &Path) -> PathBuf {
    dir.join("staging")
}

/// The bundle made ready under `dir`, where one was.
pub(crate) fn staged(dir: &Path) -> PathBuf {
    staging(dir).join("unpacked").join(BUNDLE)
}

/// The names of what the zip `archive` holds, a line each, read by way of a file beside it.
fn listed(archive: &Path) -> Result<String, String> {
    let list = archive.with_extension("list");
    let failed = |why: std::io::Error| format!("{}: {why}", list.display());
    let out = std::fs::File::create(&list).map_err(failed)?;
    let mut zipinfo = Command::new("/usr/bin/zipinfo");
    zipinfo.arg("-1").arg(archive);
    let ran = within_into(zipinfo, out.into(), TOOL_MOST, &|| {});
    let names = std::fs::read_to_string(&list).map_err(failed);
    let _ = std::fs::remove_file(&list);
    ran?;
    names
}

/// Whether every one of `names` (an archive's, a line each) unpacks inside the folder it is
/// unpacked in: none from the root, none a step up.
pub(crate) fn inside(names: &str) -> Result<(), String> {
    let out = |name: &&str| name.starts_with('/') || name.split('/').any(|part| part == "..");
    match names.lines().find(out) {
        Some(name) => Err(format!("the archive holds `{name}`, outside its folder")),
        None => Ok(()),
    }
}

/// A key of the bundle's `Info.plist`, as text.
pub(crate) fn info(app: &Path, key: &str) -> Result<String, String> {
    let plist = app.join("Contents/Info.plist");
    let out = app.with_extension(format!("{key}.txt"));
    let failed = |why: std::io::Error| format!("{}: {why}", out.display());
    let file = std::fs::File::create(&out).map_err(failed)?;
    let mut plutil = Command::new("/usr/bin/plutil");
    plutil.args(["-extract", key, "raw", "-o", "-"]).arg(&plist);
    let ran = within_into(plutil, file.into(), TOOL_MOST, &|| {});
    let said = std::fs::read_to_string(&out).map_err(failed);
    let _ = std::fs::remove_file(&out);
    ran.map_err(|_| format!("the update's bundle names no {key}"))?;
    Ok(said?.trim().to_owned())
}

/// Whether `app` is the bundle `release` names: this app's identifier, the version offered.
pub(crate) fn is_release(app: &Path, release: &AppRelease) -> Result<(), String> {
    let identifier = info(app, "CFBundleIdentifier")?;
    if identifier != IDENTIFIER {
        return Err(format!("the update is another app ({identifier})"));
    }
    let version = info(app, "CFBundleShortVersionString")?;
    if version != release.version {
        return Err(format!(
            "the update says it is {version}, not {}",
            release.version
        ));
    }
    Ok(())
}

/// `release` fetched over `reach` into the staging folder under `dir` (emptied first), held to
/// its size and digest, unpacked, and held to what it says it is and to `trusted`; `told` hears
/// the bytes fetched so far. Answers where the bundle made ready is.
pub(crate) fn stage(
    release: &AppRelease,
    reach: Reach,
    dir: &Path,
    trusted: fn(&Path) -> Result<(), String>,
    told: &dyn Fn(u64),
) -> Result<PathBuf, String> {
    let into = staging(dir);
    let made = |why: std::io::Error| format!("{}: {why}", into.display());
    let _ = std::fs::remove_dir_all(&into);
    std::fs::create_dir_all(&into).map_err(made)?;
    let readied = ready(release, reach, &into, trusted, told);
    if readied.is_err() {
        let _ = std::fs::remove_dir_all(&into);
    }
    readied
}

fn ready(
    release: &AppRelease,
    reach: Reach,
    into: &Path,
    trusted: fn(&Path) -> Result<(), String>,
    told: &dyn Fn(u64),
) -> Result<PathBuf, String> {
    let download = release.download();
    let name = download.file();
    let archive = into.join(name);
    let reach = Reach {
        most_bytes: Some(release.size),
        ..reach
    };
    fetch::file_told(&release.url, &archive, ARCHIVE_MOST, reach, told)?;
    if sha256(&archive)? != release.sha256.to_lowercase() {
        return Err(format!("{name} does not match its published checksum"));
    }
    inside(&listed(&archive)?)?;
    let unpacked = into.join("unpacked");
    std::fs::create_dir_all(&unpacked).map_err(|why| format!("{why}"))?;
    let ditto = [
        "-x".as_ref(),
        "-k".as_ref(),
        archive.as_os_str(),
        unpacked.as_os_str(),
    ];
    run("/usr/bin/ditto", &ditto)?;
    let _ = std::fs::remove_file(&archive);
    let app = unpacked.join(BUNDLE);
    if !app.is_dir() {
        return Err(format!("{name} holds no {BUNDLE}"));
    }
    is_release(&app, release)?;
    trusted(&app)?;
    Ok(app)
}

#[cfg(test)]
#[path = "stage_tests.rs"]
pub(crate) mod tests;
