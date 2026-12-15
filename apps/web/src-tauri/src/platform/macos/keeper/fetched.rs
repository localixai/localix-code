//! A release of localixd installed as its own installer (localixd's install.sh) does it: the
//! latest version read, the list of checksums fetched with its signature and the signature held
//! to the release key by the system's `ssh-keygen`, the executable of this system fetched and
//! held to its checksum, unpacked, run once to say its version, then moved whole into
//! `~/.localixd/bin/localixd-<version>`, so a copy that runs keeps its file. The one copy used
//! before is kept for a rollback, and no other; `~/.local/bin/localixd` is pointed at the new one
//! only where it already points into that folder. Last, as install.sh ends, the program is run
//! with `browsers`, so the Chromium browsers may start it for Localix Code for Chrome.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

use super::find;
use super::run::{token, within, within_from, within_into};
use super::version::{Version, checksum, sha256};
use super::{fetch, warn};

/// The namespace the release's signature is made in, as install.sh names it.
pub(crate) const NAMESPACE: &str = "localixd-release";

/// How long the latest version, the checksums, the archive and a tool may take.
const LATEST_MOST: Duration = Duration::from_secs(30);
const SUMS_MOST: Duration = Duration::from_secs(60);
const ARCHIVE_MOST: Duration = Duration::from_secs(10 * 60);
const TOOL_MOST: Duration = Duration::from_secs(60);

/// Where releases are read from and what they are held to.
pub(crate) struct Source<'a> {
    /// The address releases are under: `<releases>/latest`, `<releases>/<version>/<file>`.
    pub(crate) releases: &'a str,
    /// The release key's public half, as an SSH public key line.
    pub(crate) key: &'a str,
    /// This system as a release names it (`darwin-arm64`).
    pub(crate) system: &'a str,
}

/// This system as a release names it, from `std::env::consts`; none where there is no build.
pub(crate) fn system(os: &str, arch: &str) -> Option<&'static str> {
    match (os, arch) {
        ("macos", "aarch64") => Some("darwin-arm64"),
        ("macos", "x86_64") => Some("darwin-x64"),
        ("linux", "aarch64") => Some("linux-arm64"),
        ("linux", "x86_64") => Some("linux-x64"),
        _ => None,
    }
}

/// The allowed signers file that trusts `key` alone, for the release's namespace alone.
pub(crate) fn signers(key: &str) -> String {
    format!("{NAMESPACE} namespaces=\"{NAMESPACE}\" {}\n", key.trim())
}

/// The executable of `version` for `system`, gzipped.
pub(crate) fn archive(version: Version, system: &str) -> String {
    format!("localixd-{version}-{system}.gz")
}

/// A system tool, by its whole path, since the app's own `PATH` is not the person's.
pub(crate) fn tool(name: &str) -> Command {
    Command::new(format!("/usr/bin/{name}"))
}

/// The latest version, as `<releases>/latest` says it: one line, three numbers. `work` is a
/// folder for the answer.
pub(crate) fn latest(releases: &str, work: &Path) -> Result<Version, String> {
    let text = fetch::text(&format!("{releases}/latest"), work, LATEST_MOST)?;
    let line = text.lines().next().unwrap_or_default().trim();
    let version = Version::read(line).filter(|version| version.to_string() == line);
    version.ok_or_else(|| format!("{line:?} is not a version of localixd"))
}

/// localixd `version` fetched from `source`, checked and put in `bins` as
/// `localixd-<version>`, worked on in a folder of its own there that is removed after.
pub(crate) fn install(
    source: &Source<'_>,
    version: Version,
    bins: &Path,
) -> Result<PathBuf, String> {
    let into = bins.join(format!("localixd-{version}"));
    // Only a file is a copy: anything else there (a folder left by hand) is the person's to remove.
    if into.symlink_metadata().is_ok_and(|there| !there.is_file()) {
        return Err(format!(
            "{} is a folder, not a copy of localixd: remove it, then try again",
            into.display()
        ));
    }
    let work = bins.join(format!(".install-{}", token()));
    std::fs::create_dir_all(&work).map_err(|why| format!("{}: {why}", work.display()))?;
    let placed = fetched(source, version, &work).and_then(|program| {
        std::fs::rename(&program, &into).map_err(|why| format!("{}: {why}", into.display()))?;
        Ok(into)
    });
    let _ = std::fs::remove_dir_all(&work);
    placed
}

/// The executable of `version`, fetched into `work`, held to the signed checksums, unpacked and
/// run once: where it is in `work`.
fn fetched(source: &Source<'_>, version: Version, work: &Path) -> Result<PathBuf, String> {
    let base = format!("{}/{version}", source.releases);
    let (sums, sig) = (work.join("SHA256SUMS"), work.join("SHA256SUMS.sig"));
    fetch::file(&format!("{base}/SHA256SUMS"), &sums, SUMS_MOST)?;
    fetch::file(&format!("{base}/SHA256SUMS.sig"), &sig, SUMS_MOST)?;
    verify(source.key, &sums, &sig, work)?;
    let name = archive(version, source.system);
    let listed = std::fs::read_to_string(&sums).map_err(|why| format!("SHA256SUMS: {why}"))?;
    let want = checksum(&listed, &name)
        .ok_or_else(|| format!("localixd {version} has no build for {}", source.system))?;
    let packed = work.join(&name);
    fetch::file(&format!("{base}/{name}"), &packed, ARCHIVE_MOST)?;
    if sha256(&packed)? != want {
        return Err(format!("{name} is not the file that was signed"));
    }
    let program = work.join("localixd");
    let out = std::fs::File::create(&program).map_err(|why| format!("{name}: {why}"))?;
    let mut gzip = tool("gzip");
    gzip.arg("-dc").arg(&packed);
    within_into(gzip, out.into(), TOOL_MOST, &|| {})
        .map_err(|why| format!("{name} could not be unpacked ({why})"))?;
    let mut mode = std::fs::metadata(&program)
        .map_err(|why| format!("{name}: {why}"))?
        .permissions();
    std::os::unix::fs::PermissionsExt::set_mode(&mut mode, 0o755);
    std::fs::set_permissions(&program, mode).map_err(|why| format!("{name}: {why}"))?;
    let said = find::asked(&program, Some(&work.join("home")));
    if said.as_deref().ok().and_then(find::said) != Some(version) {
        return Err(format!("localixd {version} does not run here"));
    }
    Ok(program)
}

/// Whether `sig` is the release key's signature of `sums`.
fn verify(key: &str, sums: &Path, sig: &Path, work: &Path) -> Result<(), String> {
    let allowed = work.join("signers");
    std::fs::write(&allowed, signers(key)).map_err(|why| format!("signers: {why}"))?;
    let input = std::fs::File::open(sums).map_err(|why| format!("SHA256SUMS: {why}"))?;
    let mut check = tool("ssh-keygen");
    check
        .args(["-Y", "verify", "-f"])
        .arg(&allowed)
        .args(["-I", NAMESPACE, "-n", NAMESPACE, "-s"])
        .arg(sig);
    within_from(check, input.into(), Stdio::null(), TOOL_MOST, &|| {})
        .map_err(|why| format!("the release's signature is not the release key's ({why})"))
}

/// The app's own link in `bins` (`find::own_link`) pointed at `program`, a copy there, by its
/// name, so the home may move: made beside and moved over the old one whole.
pub(crate) fn point(bins: &Path, program: &Path) -> Result<(), String> {
    let name = program.file_name().ok_or("a copy with no name")?;
    let link = find::own_link(bins);
    let fresh = bins.join(".localixd.link");
    let _ = std::fs::remove_file(&fresh);
    let moved =
        std::os::unix::fs::symlink(name, &fresh).and_then(|()| std::fs::rename(&fresh, &link));
    moved.map_err(|why| {
        let _ = std::fs::remove_file(&fresh);
        format!(
            "{} not pointed at {}: {why}",
            link.display(),
            program.display()
        )
    })
}

/// `~/.local/bin/localixd` pointed at `program`, where it is already a link into `bins`;
/// anything else there is the person's, and left alone. Answers where it pointed before.
pub(crate) fn relink(link: &Path, bins: &Path, program: &Path) -> Option<PathBuf> {
    let target = std::fs::read_link(link).ok()?;
    // A relative link is read from its folder; an absolute one is itself.
    let target = match link.parent() {
        Some(dir) => dir.join(target),
        None => target,
    };
    let into = (target.parent()?.canonicalize().ok()) == bins.canonicalize().ok();
    if !into {
        return None;
    }
    let fresh = link.with_file_name("localixd.new");
    let _ = std::fs::remove_file(&fresh);
    let moved =
        std::os::unix::fs::symlink(program, &fresh).and_then(|()| std::fs::rename(&fresh, link));
    if let Err(why) = moved {
        let _ = std::fs::remove_file(&fresh);
        warn(&format!(
            "{} not pointed at {}: {why}",
            link.display(),
            program.display()
        ));
    }
    Some(target)
}

/// `program browsers` run, as localixd's install.sh ends: it writes the file each Chromium browser
/// reads to start localixd for Localix Code for Chrome. Never fatal: a failure is logged, since a
/// release older than that command does not know it. `program` is a whole path, so it needs no
/// `PATH`.
pub(crate) fn browsers(program: &Path) {
    let mut run = Command::new(program);
    run.arg("browsers");
    if let Err(why) = within(run, TOOL_MOST, &|| {}) {
        warn(&format!(
            "the browsers cannot start {} ({why}); a localixd older than its browsers command \
             does not know it",
            program.display()
        ));
    }
}

/// Every copy in `bins` but those `keep` names (by their file's name) removed.
pub(crate) fn prune(bins: &Path, keep: &[&Path]) {
    let kept: Vec<_> = keep.iter().filter_map(|copy| copy.file_name()).collect();
    for (_, copy) in find::installed(bins) {
        let named = copy.file_name().is_some_and(|name| kept.contains(&name));
        if !named && let Err(why) = std::fs::remove_file(&copy) {
            warn(&format!("{} not removed: {why}", copy.display()));
        }
    }
}

#[cfg(test)]
#[path = "fetched_tests.rs"]
pub(crate) mod tests;
