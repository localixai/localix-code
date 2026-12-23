//! Where localixd is on this computer, and the PATH its agents are found by. Nothing here waits on
//! a runtime: an application with none calls it from a thread of its own.

use std::ffi::{OsStr, OsString};
use std::io::Read as _;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::sync::mpsc::sync_channel;
use std::time::Duration;

/// How long the login shell may take to say its PATH: a version manager's setup is slow.
const ASKING: Duration = Duration::from_secs(5);
const MARK: &str = "__LOCALIX_PATH__";
const PROGRAM: &str = if cfg!(windows) {
    "localixd.exe"
} else {
    "localixd"
};

/// localixd is not installed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Missing;

impl std::fmt::Display for Missing {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(
            "localixd is not installed. It runs the agents on this computer. Install it in a \
             terminal: curl -fsSL https://dl.localix.ai/install.sh | sh",
        )
    }
}

impl std::error::Error for Missing {}

/// Where a copy was found: whose it is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Origin {
    /// In a folder of the PATH.
    Path,
    /// In `~/.local/bin`, where the installer links it.
    LocalBin,
    /// In localixd's own folder of programs, `~/.localixd/bin`: the link there, or the newest copy.
    Kept,
}

/// A release's version: three numbers, the later the greater. A pre-release has none.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Version(pub u32, pub u32, pub u32);

impl Version {
    /// Read from a tag or from what a build says of itself: `v0.1.5`, `0.1.5`,
    /// `0.1.5+4089808-1794411590` (the mark after `+` is the build's, of the same version).
    #[must_use]
    pub fn read(text: &str) -> Option<Self> {
        let text = text.strip_prefix('v').unwrap_or(text);
        let text = text.split_once('+').map_or(text, |(version, _)| version);
        let mut parts = text.split('.').map(|part| {
            let digits = !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
            part.parse().ok().filter(|_| digits)
        });
        let read = Self(parts.next()??, parts.next()??, parts.next()??);
        parts.next().is_none().then_some(read)
    }
}

impl std::fmt::Display for Version {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}.{}.{}", self.0, self.1, self.2)
    }
}

/// The first copy there is on this computer, `path` being the person's PATH ([`login_path`]), or the
/// process's own where it is not known.
#[must_use]
pub fn program(path: Option<&OsStr>) -> Option<PathBuf> {
    let own = std::env::var_os("PATH");
    let places = places(path.or(own.as_deref()), std::env::home_dir().as_deref());
    let mut there = places.into_iter().filter(|(at, _)| at.is_file());
    there.next().map(|(at, _)| at)
}

/// The places localixd may be in, the first to be used first, whether it is there or not: each
/// folder of `path`, then those of its installer under `home`. A copy is named by its link where it
/// has one: the daemon that runs is replaced when that link is pointed at a new version.
#[must_use]
pub fn places(path: Option<&OsStr>, home: Option<&Path>) -> Vec<(PathBuf, Origin)> {
    let listed = path.into_iter().flat_map(std::env::split_paths);
    let listed = listed.filter(|folder| !folder.as_os_str().is_empty());
    let mut places: Vec<_> = listed.map(|f| (f.join(PROGRAM), Origin::Path)).collect();
    if let Some(home) = home {
        places.push((home.join(".local/bin").join(PROGRAM), Origin::LocalBin));
        let bins = bins(home);
        let link = link(&bins);
        if link.is_file() {
            places.push((link, Origin::Kept));
        } else if let Some((_, newest)) = newest(&bins) {
            places.push((newest, Origin::Kept));
        }
    }
    places
}

/// localixd's own folder of programs under `home`: a `localixd-<version>` each.
#[must_use]
pub fn bins(home: &Path) -> PathBuf {
    home.join(".localixd/bin")
}

/// The link in localixd's folder of programs, to the copy in use: never a copy itself.
#[must_use]
pub fn link(bins: &Path) -> PathBuf {
    bins.join(PROGRAM)
}

/// Every copy in localixd's folder of programs. One that is being written there has another name.
#[must_use]
pub fn installed(bins: &Path) -> Vec<(Version, PathBuf)> {
    let entries = std::fs::read_dir(bins).into_iter().flatten().flatten();
    let copies = entries.filter_map(|entry| {
        let name = entry.file_name();
        let written = name.to_str()?.strip_prefix("localixd-")?;
        let written = written.strip_suffix(".exe").unwrap_or(written);
        let version = Version::read(written).filter(|read| read.to_string() == written)?;
        Some((version, entry.path())).filter(|(_, at)| at.is_file())
    });
    copies.collect()
}

/// The newest of them.
#[must_use]
pub fn newest(bins: &Path) -> Option<(Version, PathBuf)> {
    let copies = installed(bins).into_iter();
    copies.max_by_key(|(version, _)| *version)
}

/// localixd's own folder on this computer: `LOCALIXD_HOME`, or `~/.localixd`.
#[must_use]
pub fn folder() -> Option<PathBuf> {
    let named = std::env::var_os("LOCALIXD_HOME").map(PathBuf::from);
    named.or_else(|| Some(std::env::home_dir()?.join(".localixd")))
}

/// Where the daemon listens for the programs of this computer (its Unix socket).
#[must_use]
pub fn socket() -> Option<PathBuf> {
    Some(folder()?.join("daemon.sock"))
}

/// The PATH of the person's login shell, where it says one. It is asked until it did, and then never
/// again; each time it may take seconds. Windows has one PATH for every program, and nobody to ask.
#[must_use]
pub fn login_path() -> Option<OsString> {
    static KNOWN: OnceLock<OsString> = OnceLock::new();
    if cfg!(windows) {
        return None;
    }
    if let Some(known) = KNOWN.get() {
        return Some(known.clone());
    }
    let shell = std::env::var_os("SHELL").unwrap_or_else(|| "/bin/sh".into());
    let said = ask(&shell)?;
    Some(KNOWN.get_or_init(|| said).clone())
}

fn ask(shell: &OsStr) -> Option<OsString> {
    let line = format!("printf '\\n{MARK}%s{MARK}\\n' \"$PATH\"");
    let mut asked = Command::new(shell);
    asked.args(["-l", "-i", "-c", &line]);
    asked.stdin(Stdio::null()).stderr(Stdio::null());
    within(asked, ASKING).as_deref().and_then(path_in)
}

/// The PATH between the marks: a shell's own greeting may come before it.
fn path_in(said: &str) -> Option<OsString> {
    let path = said.split(MARK).nth(1)?;
    (!path.is_empty()).then(|| path.into())
}

/// What a program prints, when it does within `most`; one that takes longer is ended.
fn within(mut command: Command, most: Duration) -> Option<String> {
    let mut child = command.stdout(Stdio::piped()).spawn().ok()?;
    let mut output = child.stdout.take()?;
    let (done, heard) = sync_channel(1);
    #[expect(
        clippy::disallowed_methods,
        reason = "there may be no runtime here, and the wait has an end"
    )]
    std::thread::spawn(move || {
        let mut said = String::new();
        let read = output.read_to_string(&mut said);
        // Nobody listens any more once it took too long.
        let _ = done.send(read.is_ok().then_some(said));
    });
    let said = heard.recv_timeout(most).ok().flatten();
    // One that ended already is not there to be ended.
    let _ = child.kill();
    let _ = child.wait();
    said
}

#[cfg(test)]
#[path = "find_tests.rs"]
mod tests;
