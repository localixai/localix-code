//! localixd, the daemon every chat speaks to: found where the person keeps it as a chat's link
//! starts, installed into its own home when it is nowhere (at that moment, never at the app's
//! start), and kept up to date there by the app's own update check. A copy the person put
//! elsewhere (a package, a build of their own, `LOCALIX_CODE_LOCALIXD`) is theirs and never changed.
//!
//! `Daemon` is the one owner of which copy the chats use and of the last update that failed;
//! Settings reads it through the updater. One install runs at a time: chats that open while it
//! runs wait for it and use what it installed.
//!
//! localixd's daemon is shared: each chat's `acp` reaches one `serve`, which follows the file it
//! was started from and retires, once no turn is in flight, when that is pointed at a new version;
//! the next `acp` starts the new one. So a copy the app keeps is started through a link (its own,
//! `~/.localixd/bin/localixd`, or the installer's in `~/.local/bin`), and an update points both
//! anew. Besides the app's own check, a chat opening looks for a newer release, at most hourly
//! and only where the person lets updates be made for them.

mod ask;
mod fetched;
mod find;

use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock, TryLockError};
use std::time::{Duration, Instant};

pub use ask::ask;
pub use find::{Found, Origin};

use crate::update::Version;

/// The localixd the chats are built for, the SDK's version (`build.rs`, from
/// `localixd/sdk/package.json`): a copy older than it counts as missing, and an install never
/// brings an older one, so a chat never meets a daemon older than its contract.
const NEEDS: Version = include!(concat!(env!("OUT_DIR"), "/localixd_needs.rs"));

/// How long after one check a chat opening may look for a newer release again.
const LOOK_AGAIN: Duration = Duration::from_secs(60 * 60);

/// What a person runs in a terminal to install localixd themselves.
pub const INSTALL: &str = "curl -fsSL https://dl.localix.ai/install.sh | sh";

/// Where localixd's releases are, and the public half of the key they are signed with, as its
/// install.sh names both.
const RELEASES: &str = "https://dl.localix.ai/localixd";
const RELEASE_KEY: &str =
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIK5CuI8tXq/x7kk80Jfo+zFAY5yprwcOv1uasCxYLHkt";

/// What the daemon's keeper works with: given whole, so a test names its own home and releases.
pub(crate) struct Given {
    /// The person's home: `~/.local/bin` and `~/.localixd` are under it.
    pub(crate) home: Option<PathBuf>,
    pub(crate) releases: String,
    pub(crate) key: String,
    /// This system as a release names it; none where there is no build.
    pub(crate) system: Option<&'static str>,
    /// `LOCALIX_CODE_LOCALIXD`: a copy the person names, used as it is.
    pub(crate) named: Option<OsString>,
    /// The oldest localixd the chats speak to: [`NEEDS`] for this app.
    pub(crate) needs: Version,
}

/// What the keeper says of itself, for Settings.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Told {
    /// The copy the last chat's link started.
    pub used: Option<Found>,
    /// Why the last update did not go through, in the person's words.
    pub failed: Option<String>,
    /// The version being installed, while an install or an update runs.
    pub installing: Option<Version>,
}

/// What bringing the copy the app keeps up to date came to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Updated {
    /// This newer release installed: the next link starts it.
    Installed(Version),
    /// The latest release is no newer than the copy kept, which is this version.
    Newest(Version),
    /// The latest release could not be read or installed: why, in the person's words.
    Failed(String),
    /// localixd's home keeps no copy: none is installed yet, or the person's own is used.
    NotKept,
}

/// localixd as the app finds, installs and keeps it.
pub struct Daemon {
    given: Given,
    versions: find::Versions,
    told: Mutex<Told>,
    /// Held while an install or an update runs.
    installing: Mutex<()>,
    changed: OnceLock<Arc<dyn Fn() + Send + Sync>>,
    /// When a newer release was last looked for.
    checked: Mutex<Option<Instant>>,
    /// Whether the person lets updates be made for them: none, as for a test's windows, is no.
    wanted: OnceLock<Arc<dyn Fn() -> bool + Send + Sync>>,
    /// The copy the person chose in Settings, read as each link starts.
    chosen: OnceLock<Arc<dyn Fn() -> Option<PathBuf> + Send + Sync>>,
}

impl Daemon {
    pub(crate) fn new(given: Given) -> Self {
        Self {
            given,
            versions: find::Versions::default(),
            told: Mutex::new(Told {
                used: None,
                failed: None,
                installing: None,
            }),
            installing: Mutex::new(()),
            changed: OnceLock::new(),
            checked: Mutex::new(None),
            wanted: OnceLock::new(),
            chosen: OnceLock::new(),
        }
    }

    /// The keeper of this app: the person's home, the real releases and release key.
    pub fn of_this_app() -> Self {
        Self::new(Given {
            home: std::env::var_os("HOME").map(PathBuf::from),
            releases: RELEASES.to_string(),
            key: RELEASE_KEY.to_string(),
            system: fetched::system(std::env::consts::OS, std::env::consts::ARCH),
            named: std::env::var_os("LOCALIX_CODE_LOCALIXD").filter(|named| !named.is_empty()),
            needs: NEEDS,
        })
    }

    /// `changed` is called whenever what [`Daemon::told`] answers changed. Given once.
    pub fn on_change(&self, changed: Arc<dyn Fn() + Send + Sync>) {
        let _ = self.changed.set(changed);
    }

    pub fn told(&self) -> Told {
        crate::lock(&self.told).clone()
    }

    /// `wanted` says whether the person lets updates be made for them (the app's setting). Given
    /// once, as the app's own checks begin.
    pub fn wanted_when(&self, wanted: Arc<dyn Fn() -> bool + Send + Sync>) {
        let _ = self.wanted.set(wanted);
    }

    /// `chosen` answers the copy the person chose in Settings, if any: used as it is, after
    /// `LOCALIX_CODE_LOCALIXD`. Given once, as the app's own checks begin.
    pub fn chosen_by(&self, chosen: Arc<dyn Fn() -> Option<PathBuf> + Send + Sync>) {
        let _ = self.chosen.set(chosen);
    }

    /// A newer release looked for on a thread of its own, as a chat opens: not when one was
    /// looked for within the hour, nor when the person makes their updates themselves.
    pub fn update_soon(self: &Arc<Self>) {
        if !self.wanted.get().is_some_and(|wanted| wanted()) {
            return;
        }
        if crate::lock(&self.checked).is_some_and(|at| at.elapsed() < LOOK_AGAIN) {
            return;
        }
        let daemon = Arc::clone(self);
        let looked = std::thread::Builder::new()
            .name("localixd-update".into())
            .spawn(move || daemon.update());
        if let Err(why) = looked {
            log::warn!("localixd: no update check (no thread: {why})");
        }
    }

    fn tell(&self, change: impl FnOnce(&mut Told)) {
        let changed = {
            let mut told = crate::lock(&self.told);
            let before = told.clone();
            change(&mut told);
            *told != before
        };
        if let Some(call) = self.changed.get().filter(|_| changed) {
            call();
        }
    }

    /// The copy a chat starts, looked for on the login shell's `path` and in the home; when
    /// there is none, the latest release installed, `installing` told its version first (none
    /// when another chat's install is under way and has not read it yet). Runs as long as an
    /// install does: never on the window's thread.
    pub fn ready(
        &self,
        path: Option<&OsStr>,
        installing: &dyn Fn(Option<Version>),
    ) -> Result<Found, String> {
        let found = match self.found(path) {
            Some(found) => found,
            None => self.installed(path, installing)?,
        };
        self.tell(|told| told.used = Some(found.clone()));
        Ok(found)
    }

    /// The copy a chat would start now, looked for and never installed: for Settings, before
    /// any chat has started one.
    pub fn look(&self, path: Option<&OsStr>) -> Option<Found> {
        let found = self.found(path)?;
        self.tell(|told| told.used = Some(found.clone()));
        Some(found)
    }

    fn found(&self, path: Option<&OsStr>) -> Option<Found> {
        let chosen = || self.chosen.get().and_then(|chosen| chosen());
        let named = (self.given.named.as_ref())
            .map(|named| (PathBuf::from(named), Origin::Named))
            .or_else(|| chosen().map(|program| (program, Origin::Chosen)));
        if let Some((program, from)) = named {
            let version = self.versions.of(&program);
            return Some(Found {
                program,
                version,
                from,
            });
        }
        let home = self.given.home.as_deref();
        let bins = home.map(find::bins);
        if let Some(bins) = &bins {
            linked(bins);
        }
        let places = find::places(path, home);
        find::first(places, bins.as_deref(), self.given.needs, |program| {
            self.versions.of(program)
        })
    }

    fn installed(
        &self,
        path: Option<&OsStr>,
        installing: &dyn Fn(Option<Version>),
    ) -> Result<Found, String> {
        let held = match self.installing.try_lock() {
            Ok(held) => held,
            Err(TryLockError::Poisoned(held)) => held.into_inner(),
            Err(TryLockError::WouldBlock) => {
                installing(self.told().installing);
                crate::lock(&self.installing)
            }
        };
        // Another chat's install may have put it in place meanwhile.
        if let Some(found) = self.found(path) {
            return Ok(found);
        }
        let (home, bins) = self.bins()?;
        // The latest release, never older than the chats need: while it is (a release of the app
        // before its daemon's), the version they need, which an install then fetches by name.
        let needs = self.given.needs;
        let version =
            fetched::latest(&self.given.releases, &bins).map_or(needs, |latest| latest.max(needs));
        installing(Some(version));
        let program = self.put(&home, &bins, version)?;
        drop(held);
        let from = Origin::Kept;
        Ok(Found {
            program,
            version: Some(version),
            from,
        })
    }

    /// The home and localixd's folder of programs in it, made as its installer makes them: the
    /// home's folder readable by the person alone.
    fn bins(&self) -> Result<(PathBuf, PathBuf), String> {
        let home = (self.given.home.clone()).ok_or("HOME is not set, so localixd has no place")?;
        let bins = find::bins(&home);
        std::fs::create_dir_all(&bins).map_err(|why| format!("{}: {why}", bins.display()))?;
        if let Some(own) = bins.parent() {
            let mut mode = std::fs::metadata(own)
                .map_err(|why| format!("{}: {why}", own.display()))?
                .permissions();
            std::os::unix::fs::PermissionsExt::set_mode(&mut mode, 0o700);
            std::fs::set_permissions(own, mode)
                .map_err(|why| format!("{}: {why}", own.display()))?;
        }
        Ok((home, bins))
    }

    /// `version` installed into `bins`, `~/.local/bin/localixd` pointed at it where it pointed
    /// into `bins`, the copies but it and the one used before removed, and the browsers let
    /// start the program a chat starts. Holds the install.
    fn put(&self, home: &Path, bins: &Path, version: Version) -> Result<PathBuf, String> {
        let system = (self.given.system).ok_or("there is no build of localixd for this system")?;
        let before = find::newest(bins).map(|(_, copy)| copy);
        let source = fetched::Source {
            releases: &self.given.releases,
            key: &self.given.key,
            system,
        };
        self.tell(|told| told.installing = Some(version));
        let placed = fetched::install(&source, version, bins);
        self.tell(|told| told.installing = None);
        let program = placed?;
        let link = home.join(".local/bin/localixd");
        let before = fetched::relink(&link, bins, &program).or(before);
        let mut keep = vec![program.as_path()];
        keep.extend(before.as_deref());
        fetched::prune(bins, &keep);
        log::info!("localixd {version} installed at {}", program.display());
        // Started through the app's link, which a daemon follows to the next version.
        let started = match fetched::point(bins, &program) {
            Ok(()) => find::own_link(bins),
            Err(why) => {
                log::warn!("localixd: {why}");
                program
            }
        };
        fetched::browsers(&started);
        Ok(started)
    }

    /// The copy in localixd's home brought up to the latest release, when there is one there:
    /// part of the app's update check, at its moments and under its setting, and what a chat's
    /// Install asks for at once. A chat already linked keeps its process; the next link starts
    /// the new copy. Only a failure to install is told to Settings; a host out of reach is
    /// logged, as the app's own check says it.
    pub fn update(&self) -> Updated {
        *crate::lock(&self.checked) = Some(Instant::now());
        let Some(home) = self.given.home.clone() else {
            return Updated::NotKept;
        };
        let bins = find::bins(&home);
        let Some((have, _)) = find::newest(&bins) else {
            return Updated::NotKept;
        };
        let _held = crate::lock(&self.installing);
        let latest = match fetched::latest(&self.given.releases, &bins) {
            Ok(latest) => latest,
            Err(why) => {
                log::warn!("localixd: no update check: {why}");
                return Updated::Failed(format!("no newer localixd could be looked for: {why}"));
            }
        };
        if latest <= have {
            self.tell(|told| told.failed = None);
            return Updated::Newest(have);
        }
        match self.put(&home, &bins, latest) {
            Ok(_) => {
                self.tell(|told| told.failed = None);
                Updated::Installed(latest)
            }
            Err(why) => {
                log::warn!("localixd {latest}: {why}");
                let why = format!("localixd {latest} could not be installed: {why}");
                self.tell(|told| told.failed = Some(why.clone()));
                Updated::Failed(why)
            }
        }
    }
}

/// The app's link in `bins` made where it is missing and a copy is there (one installed before the
/// app kept a link, or by localixd's installer), pointed at the newest: a chat starts through it.
fn linked(bins: &Path) {
    if find::own_link(bins).is_file() {
        return;
    }
    if let Some((_, newest)) = find::newest(bins)
        && let Err(why) = fetched::point(bins, &newest)
    {
        log::warn!("localixd: {why}");
    }
}

#[cfg(test)]
#[path = "localixd_needs_tests.rs"]
mod needs_tests;
#[cfg(test)]
#[path = "localixd_tests.rs"]
mod tests;
