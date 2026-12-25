//! Which `twin` this daemon speaks to: the release it pins (`data/twin.json`: a version, its
//! archive, its SHA-256 and size), a person's own one when it is as new, else the pinned one in the
//! daemon's own folder, downloaded when a person first asks for a device and never before. The
//! archive is fetched, held to its digest, unpacked and put in place as an agent's build is
//! (`crate::install`), so nothing half done is ever run. Until twin's release is out the pin holds
//! no digest: any own `twin` serves then, whatever its version, and there is nothing to download.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use localixd_http::Client;
use localixd_os::{Native, Places as _};
use localixd_process::{Program, Run};
use localixd_registry::Platform;
use localixd_registry::definition::BuildDigest;
use localixd_registry::entry::{Sha256, Target};
use serde::{Deserialize, Deserializer};

use crate::install::{Build, Limits, install_build};
use crate::progress::Progress;

/// The program's name.
pub(super) const PROGRAM: &str = "twin";
/// Where its installer puts a person's own, in their home.
const INSTALLED: &str = ".local/bin/twin";
/// The pin this build carries.
const PINNED: &str = include_str!("../../data/twin.json");
/// Another pin, by its file: a release tried before it is out, from an address of this machine.
const PIN_FILE: &str = "LOCALIXD_TWIN_PIN";
/// How long the download may take on a slow line.
const DOWNLOAD_WITHIN: Duration = Duration::from_secs(600);
/// How long a program may take to say its version.
const VERSION_WITHIN: Duration = Duration::from_secs(5);

/// The release this daemon pins.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Pin {
    version: String,
    archive: String,
    /// None until the release is out.
    #[serde(deserialize_with = "digest")]
    sha256: Option<Sha256>,
    size: Option<u64>,
}

/// A digest, or `null`; anything else is no pin.
fn digest<'de, D: Deserializer<'de>>(from: D) -> Result<Option<Sha256>, D::Error> {
    let Some(text) = Option::<String>::deserialize(from)? else {
        return Ok(None);
    };
    Sha256::parse(&text)
        .map(Some)
        .ok_or_else(|| serde::de::Error::custom("not a SHA-256"))
}

/// The program a device is run by, where there is one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Found {
    /// One new enough.
    Here(PathBuf),
    /// The person's own, older than this daemon needs.
    Old,
    /// None.
    Missing,
}

/// What `twin version --json` answers.
#[derive(Deserialize)]
struct Said {
    version: String,
}

/// A version's numbers, so that 0.10.0 is after 0.9.0; one that is no version is before all.
fn numbers(version: &str) -> Vec<u64> {
    let whole = version.split(['-', '+']).next().unwrap_or_default();
    (whole.split('.'))
        .map(|part| part.parse().unwrap_or(0))
        .collect()
}

impl Pin {
    /// The pin `env` names, else this build's own; none when it does not read, which a test holds
    /// this build's to.
    pub(super) fn of(env: &BTreeMap<String, String>) -> Option<Self> {
        match env.get(PIN_FILE) {
            Some(file) => serde_json::from_str(&std::fs::read_to_string(file).ok()?).ok(),
            None => serde_json::from_str(PINNED).ok(),
        }
    }

    /// How much there is to download; none until the release is out.
    pub(super) const fn size(&self) -> Option<u64> {
        self.size
    }

    /// Where the daemon keeps this release, and the program in it.
    fn place(&self, home: &Path) -> (PathBuf, PathBuf) {
        let dir = home.join(PROGRAM).join(&self.version);
        let program = dir.join(PROGRAM);
        (dir, program)
    }

    /// Whether the program at `path` is as new as this release.
    async fn met_by(&self, path: &Path, env: &BTreeMap<String, String>) -> bool {
        if self.sha256.is_none() {
            return true;
        }
        let asks = Program::new(path).args(["version", "--json"]).env(env);
        let run = Run::new(asks).deadline(VERSION_WITHIN);
        let said = localixd_process::run(&run).await.ok();
        said.and_then(|output| serde_json::from_slice::<Said>(&output.stdout).ok())
            .is_some_and(|said| numbers(&said.version) >= numbers(&self.version))
    }

    /// The program to run now: the person's own where it is new enough, else the daemon's.
    pub(super) async fn find(&self, env: &BTreeMap<String, String>, home: &Path) -> Found {
        let own = own(env);
        if let Some(own) = &own
            && self.met_by(own, env).await
        {
            return Found::Here(own.clone());
        }
        let (_, ours) = self.place(home);
        if ours.is_file() {
            return Found::Here(ours);
        }
        if own.is_some() {
            Found::Old
        } else {
            Found::Missing
        }
    }

    /// Downloads this release into the daemon's folder, its bytes counted by `progress`.
    ///
    /// # Errors
    /// Why not, in words for a person.
    pub(super) async fn install(&self, home: &Path, progress: &Progress) -> Result<(), String> {
        let Some(sha256) = self.sha256.clone() else {
            return Err("this release of twin is not out yet".to_owned());
        };
        let (dir, _) = self.place(home);
        let parent = home.join(PROGRAM);
        std::fs::create_dir_all(&parent).map_err(|error| error.to_string())?;
        let target = Target {
            archive: self.archive.clone(),
            sha256: Some(sha256.clone()),
            cmd: format!("./{PROGRAM}"),
            args: None,
            env: None,
        };
        let build = Build {
            name: PROGRAM,
            target: &target,
            digest: &BuildDigest::Sha256(sha256),
        };
        let client = Client::new(DOWNLOAD_WITHIN);
        install_build(build, &dir, &client, Limits::default(), progress)
            .await
            .map(drop)
            .map_err(|error| error.to_string())
    }
}

/// Whether twin runs on this kind of machine at all.
pub(super) fn runs_here() -> bool {
    crate::platform::this_platform() == Some(Platform::DarwinAarch64)
}

/// A person's own program: on the daemon's `PATH`, then where its installer puts it.
fn own(env: &BTreeMap<String, String>) -> Option<PathBuf> {
    let path = env.get("PATH").map(String::as_str);
    let home = Native::home(env).map(Path::new);
    let here = home.unwrap_or_else(|| Path::new("/"));
    localixd_fs::command::find_command(PROGRAM, path, here).or_else(|| {
        let installed = home?.join(INSTALLED);
        localixd_fs::command::find_command(installed.to_str()?, None, here)
    })
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use super::*;

    #[test]
    fn this_builds_pin_reads_whole_or_waits_for_its_release_whole() {
        let pin = Pin::of(&BTreeMap::new()).unwrap();
        assert_eq!(pin.sha256.is_some(), pin.size.is_some());
        assert!(pin.archive.contains(&format!("/v{}/", pin.version)));
        assert!(pin.archive.starts_with("https://"));
    }

    #[test]
    fn versions_are_compared_by_their_numbers() {
        assert!(numbers("0.10.0") > numbers("0.9.4"));
        assert!(numbers("0.3.0-rc.1") >= numbers("0.3.0"));
        assert!(numbers("dev") < numbers("0.0.1"));
    }
}
