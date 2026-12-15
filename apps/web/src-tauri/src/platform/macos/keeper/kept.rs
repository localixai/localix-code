//! The copy localixd's home keeps: the latest release installed there when there is no copy
//! anywhere, and brought up to date there, each time as localixd's installer does it, with the
//! app's link and the installer's moved to the new copy.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::TryLockError;
use std::time::Instant;

use super::version::Version;
use super::{Found, Keeper, Origin, Updated, fetched, find, held, warn};

impl Keeper {
    /// The latest release installed, never older than the page needs; when another install runs,
    /// what it installed.
    pub(super) fn installed(&self, path: Option<&OsStr>) -> Result<Found, String> {
        let hold = match self.installing.try_lock() {
            Ok(hold) => hold,
            Err(TryLockError::Poisoned(hold)) => hold.into_inner(),
            Err(TryLockError::WouldBlock) => held(&self.installing),
        };
        // Another install may have put it in place meanwhile.
        if let Some(found) = self.found(path) {
            return Ok(found);
        }
        let (home, bins) = self.bins()?;
        // The latest release, never older than the page needs: while it is (a release of the app
        // before its daemon's), the version it needs, which an install then fetches by name.
        let needs = self.given.needs;
        let version =
            fetched::latest(&self.given.releases, &bins).map_or(needs, |latest| latest.max(needs));
        let program = self.put(&home, &bins, version)?;
        drop(hold);
        Ok(Found {
            program,
            version: Some(version),
            from: Origin::Kept,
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
    /// start the program a connection starts. Holds the install.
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
        // Started through the app's link, which a daemon follows to the next version.
        let started = match fetched::point(bins, &program) {
            Ok(()) => find::own_link(bins),
            Err(why) => {
                warn(&why);
                program
            }
        };
        fetched::browsers(&started);
        Ok(started)
    }

    /// The copy in localixd's home brought up to the latest release, when there is one there: as
    /// the app starts, at most hourly as a connection opens, and when the person asks. A
    /// connection already open keeps its process; the next one starts the new copy. Only a
    /// failure to install is told; a host out of reach is answered and logged.
    pub(crate) fn update(&self) -> Updated {
        *held(&self.checked) = Some(Instant::now());
        let Some(home) = self.given.home.clone() else {
            return Updated::NotKept;
        };
        let bins = find::bins(&home);
        let Some((have, _)) = find::newest(&bins) else {
            return Updated::NotKept;
        };
        let _hold = held(&self.installing);
        let latest = match fetched::latest(&self.given.releases, &bins) {
            Ok(latest) => latest,
            Err(why) => {
                warn(&format!("no update check: {why}"));
                return Updated::Failed(format!("no newer localixd could be looked for: {why}"));
            }
        };
        if latest <= have {
            self.tell(|told| told.failed = None);
            return Updated::Newest(have);
        }
        // Never a daemon older than this client's contract: the copy kept stays as it is.
        let needs = self.given.needs;
        if latest < needs {
            return Updated::Failed(format!(
                "localixd {latest} is the latest release, older than {needs}, the oldest this \
                 app works with: it is not installed"
            ));
        }
        match self.put(&home, &bins, latest) {
            Ok(_) => {
                // The copy used, when it is the one kept, is now the new version.
                self.tell(|told| {
                    told.failed = None;
                    if let Some(used) = told.used.as_mut().filter(|used| used.from == Origin::Kept)
                    {
                        used.version = Some(latest);
                    }
                });
                Updated::Installed(latest)
            }
            Err(why) => {
                warn(&format!("{latest}: {why}"));
                let why = format!("localixd {latest} could not be installed: {why}");
                self.tell(|told| told.failed = Some(why.clone()));
                Updated::Failed(why)
            }
        }
    }
}

/// The app's link in `bins` made where it is missing and a copy is there (one installed before
/// the app kept a link, or by localixd's installer), pointed at the newest: a connection starts
/// through it.
pub(super) fn linked(bins: &Path) {
    if find::own_link(bins).is_file() {
        return;
    }
    if let Some((_, newest)) = find::newest(bins)
        && let Err(why) = fetched::point(bins, &newest)
    {
        warn(&why);
    }
}
