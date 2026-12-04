//! Where localixd is found, in the order a chat looks as its link starts: the login shell's
//! `PATH`, `~/.local/bin` (where localixd's installer links it), then localixd's own home: the
//! app's link there, `~/.localixd/bin/localixd`, else the newest copy, `localixd-<version>`. A
//! chat starts its copy through a link where there is one, since localixd's shared daemon follows
//! the file it was started from and retires when that is pointed at a new version. A copy older than the version the chat needs
//! counts as missing; its version is read once per file and modification time, by running it
//! with `--version`. Which copy the app keeps up to date is said here too: only one in that home.

use std::collections::HashMap;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use crate::update::Version;

/// How long `localixd --version` may take.
const SAYS_MOST: Duration = Duration::from_secs(10);

/// Where the copy the chats use came from: what Settings says of it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Origin {
    /// `LOCALIX_CODE_LOCALIXD` names it: a build of the person's own, never changed.
    Named,
    /// The person chose it in Settings: theirs, never changed.
    Chosen,
    /// On the login shell's `PATH`, not in localixd's home: the person's, never changed.
    Path,
    /// In `~/.local/bin`, not a link into localixd's home: the person's, never changed.
    LocalBin,
    /// In localixd's home (`~/.localixd/bin`), itself or through a link: kept up to date.
    Kept,
}

impl Origin {
    /// Where it is from, in the person's words.
    pub fn words(self) -> &'static str {
        match self {
            Self::Named => "from LOCALIX_CODE_LOCALIXD",
            Self::Chosen => "chosen in Settings",
            Self::Path => "from your PATH",
            Self::LocalBin => "from ~/.local/bin",
            Self::Kept => "kept up to date by Localix Code",
        }
    }
}

/// The copy of localixd a chat starts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Found {
    pub program: PathBuf,
    /// What it says it is; none where it says no version (a build of the person's own).
    pub version: Option<Version>,
    pub from: Origin,
}

/// localixd's own folder of programs under `home`.
pub(super) fn bins(home: &Path) -> PathBuf {
    home.join(".localixd/bin")
}

/// The app's link in localixd's folder of programs, to the copy in use: never a copy itself.
pub(super) fn own_link(bins: &Path) -> PathBuf {
    bins.join("localixd")
}

/// The places looked in, in order: each `PATH` folder's `localixd`, `~/.local/bin/localixd`,
/// then the app's link in localixd's home, else the newest copy there.
pub(super) fn places(path: Option<&OsStr>, home: Option<&Path>) -> Vec<(PathBuf, Origin)> {
    let listed = path.into_iter().flat_map(std::env::split_paths);
    let mut places: Vec<(PathBuf, Origin)> = listed
        .map(|dir| (dir.join("localixd"), Origin::Path))
        .collect();
    if let Some(home) = home {
        places.push((home.join(".local/bin/localixd"), Origin::LocalBin));
        let link = own_link(&bins(home));
        if link.is_file() {
            places.push((link, Origin::Kept));
        } else if let Some((_, newest)) = newest(&bins(home)) {
            places.push((newest, Origin::Kept));
        }
    }
    places
}

/// Every `localixd-<version>` file in `bins`: a whole version only, so a copy being moved in
/// (`.localixd-…`) or anything else there is none.
pub(super) fn installed(bins: &Path) -> Vec<(Version, PathBuf)> {
    let Ok(entries) = std::fs::read_dir(bins) else {
        return vec![];
    };
    (entries.filter_map(Result::ok))
        .filter_map(|entry| {
            let name = entry.file_name();
            let written = name.to_str()?.strip_prefix("localixd-")?;
            let version = Version::read(written).filter(|read| read.to_string() == written)?;
            let path = entry.path();
            path.is_file().then_some((version, path))
        })
        .collect()
}

/// The newest copy in `bins`.
pub(super) fn newest(bins: &Path) -> Option<(Version, PathBuf)> {
    installed(bins)
        .into_iter()
        .max_by_key(|(version, _)| *version)
}

/// Whether `program` is a copy in `bins`, itself or through links: one the app keeps up to date.
pub(super) fn is_kept(program: &Path, bins: &Path) -> bool {
    match (program.canonicalize(), bins.canonicalize()) {
        (Ok(program), Ok(bins)) => program.parent() == Some(bins.as_path()),
        _ => false,
    }
}

/// The version `localixd --version` said: its last word, three numbers.
pub(super) fn said(text: &str) -> Option<Version> {
    text.split_whitespace().last().and_then(Version::read)
}

/// The first of `places` that is a file and is not older than `needs`, `version` reading what
/// one says it is. A copy that says no version is used as it is: the person built it.
pub(super) fn first(
    places: Vec<(PathBuf, Origin)>,
    bins: Option<&Path>,
    needs: Version,
    version: impl Fn(&Path) -> Option<Version>,
) -> Option<Found> {
    (places.into_iter())
        .filter(|(program, _)| program.is_file())
        .find_map(|(program, from)| {
            let version = version(&program);
            if version.is_some_and(|version| version < needs) {
                return None;
            }
            let kept = bins.is_some_and(|bins| is_kept(&program, bins));
            let from = if kept { Origin::Kept } else { from };
            Some(Found {
                program,
                version,
                from,
            })
        })
}

/// What `program --version` prints, run within a deadline; `home`, where given, is its
/// `LOCALIXD_HOME` (a copy not yet installed is run so, as localixd's installer does).
pub(super) fn asked(program: &Path, home: Option<&Path>) -> Result<String, String> {
    let out = std::env::temp_dir().join(format!("localix-code-localixd-says-{}", crate::token()));
    let failed = |why: std::io::Error| format!("{}: {why}", out.display());
    let file = std::fs::File::create(&out).map_err(failed)?;
    let mut command = Command::new(program);
    command.arg("--version");
    if let Some(home) = home {
        command.env("LOCALIXD_HOME", home);
    }
    let ran = crate::fetch::within_into(command, file.into(), SAYS_MOST, &|| {});
    let said = std::fs::read_to_string(&out).map_err(failed);
    let _ = std::fs::remove_file(&out);
    ran?;
    said
}

/// The versions copies said, by the file they are and its modification time: a copy is run
/// once until it changes.
#[derive(Default)]
pub(super) struct Versions(Mutex<HashMap<PathBuf, (SystemTime, Option<Version>)>>);

impl Versions {
    /// The version `program` says it is.
    pub(super) fn of(&self, program: &Path) -> Option<Version> {
        let real = program.canonicalize().ok()?;
        let stamp = std::fs::metadata(&real)
            .and_then(|file| file.modified())
            .ok()?;
        if let Some((at, version)) = crate::lock(&self.0).get(&real)
            && *at == stamp
        {
            return *version;
        }
        // Run with no lock held: another chat looks meanwhile.
        let version = asked(&real, None).ok().as_deref().and_then(said);
        crate::lock(&self.0).insert(real, (stamp, version));
        version
    }
}

#[cfg(test)]
#[path = "find_tests.rs"]
mod tests;
