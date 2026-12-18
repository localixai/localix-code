//! localixd's keeper on this Mac: the copy a connection starts, found where the person keeps it,
//! installed into its own home when it is nowhere (as a connection asks for it or the person
//! does, never at the app's start), and kept up to date there. A copy the person put elsewhere (a
//! package, a build of their own, `LOCALIX_CODE_LOCALIXD`) is theirs and never changed.
//!
//! `Keeper` is the one owner of which copy is used, of the install under way and of the last
//! update that failed; the app holds it in its state and the page reads it through the commands
//! (`commands.rs`) and the `keeper` event. One install runs at a time: a connection that asks
//! while one runs waits for it and uses what it installed.
//!
//! localixd's daemon is shared: each `acp` reaches one `serve`, which follows the file it was
//! started from and retires, once no turn is in flight, when that is pointed at a new version. So
//! a copy the app keeps is started through a link (its own, `~/.localixd/bin/localixd`, or the
//! installer's in `~/.local/bin`), and an update points both anew.

pub(crate) mod commands;
pub(crate) mod fetch;
mod fetched;
mod find;
mod kept;
pub(crate) mod run;
mod version;

use std::ffi::{OsStr, OsString};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

pub(crate) use find::{Found, Origin};
use version::Version;

/// The localixd the page is built for, the SDK's version (`build.rs`, from
/// `localixd/sdk/package.json`): a copy older than it counts as missing, and an install never
/// brings an older one, so the page never meets a daemon older than its contract.
const NEEDS: Version = include!(concat!(env!("OUT_DIR"), "/localixd_needs.rs"));

/// How long after one check a connection may look for a newer release again.
const LOOK_AGAIN: Duration = Duration::from_secs(60 * 60);

/// Where localixd's releases are, and the public half of the key they are signed with, as its
/// install.sh names both.
const RELEASES: &str = "https://dl.localix.ai/localixd";
const RELEASE_KEY: &str =
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIK5CuI8tXq/x7kk80Jfo+zFAY5yprwcOv1uasCxYLHkt";

/// What the keeper works with: given whole, so a test names its own home and releases.
pub(crate) struct Given {
    /// The person's home: `~/.local/bin` and `~/.localixd` are under it.
    pub(crate) home: Option<PathBuf>,
    /// The address releases are under.
    pub(crate) releases: String,
    /// The release key's public half, as an SSH public key line.
    pub(crate) key: String,
    /// This system as a release names it; none where there is no build.
    pub(crate) system: Option<&'static str>,
    /// `LOCALIX_CODE_LOCALIXD`: a copy the person names, used as it is.
    pub(crate) named: Option<OsString>,
    /// The oldest localixd the page speaks to: [`NEEDS`] for this app.
    pub(crate) needs: Version,
}

/// What the keeper says of itself, for the page.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Told {
    /// The copy last found or started.
    pub(crate) used: Option<Found>,
    /// Why the last update did not go through, in the person's words.
    pub(crate) failed: Option<String>,
    /// The version being installed, while an install or an update runs.
    pub(crate) installing: Option<Version>,
    /// Whether the first look, as the app starts, still runs.
    pub(crate) looking: bool,
}

/// What bringing the copy the app keeps up to date came to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Updated {
    /// This newer release installed: the next connection starts it.
    Installed(Version),
    /// The latest release is no newer than the copy kept, which is this version.
    Newest(Version),
    /// The latest release could not be read or installed: why, in the person's words.
    Failed(String),
    /// localixd's home keeps no copy: none is installed yet, or the person's own is used.
    NotKept,
}

/// A part told each time what the keeper tells changes.
type Listener = Arc<dyn Fn() + Send + Sync>;

/// localixd as the app finds, installs and keeps it.
pub(crate) struct Keeper {
    given: Given,
    versions: find::Versions,
    told: Mutex<Told>,
    /// Held while an install or an update runs.
    installing: Mutex<()>,
    changed: Mutex<Vec<Listener>>,
    /// When a newer release was last looked for.
    checked: Mutex<Option<Instant>>,
}

/// `mutex` held, also after a panicked holder: what it guards is whole between changes.
fn held<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What the keeper did that the person is not shown, for the app's log (the system's).
fn warn(what: &str) {
    eprintln!("localixd: {what}");
}

impl Keeper {
    pub(crate) fn new(given: Given) -> Self {
        Self {
            given,
            versions: find::Versions::default(),
            told: Mutex::new(Told::default()),
            installing: Mutex::new(()),
            changed: Mutex::new(Vec::new()),
            checked: Mutex::new(None),
        }
    }

    /// The keeper of this app: the person's home, the real releases and release key.
    pub(crate) fn of_this_app() -> Self {
        Self::new(Given {
            home: std::env::var_os("HOME").map(PathBuf::from),
            releases: RELEASES.to_string(),
            key: RELEASE_KEY.to_string(),
            system: fetched::system(std::env::consts::OS, std::env::consts::ARCH),
            named: std::env::var_os("LOCALIX_CODE_LOCALIXD").filter(|named| !named.is_empty()),
            needs: NEEDS,
        })
    }

    /// `changed` is called whenever what [`Keeper::told`] answers changed.
    pub(crate) fn on_change(&self, changed: Listener) {
        held(&self.changed).push(changed);
    }

    /// What the keeper says of itself now.
    pub(crate) fn told(&self) -> Told {
        held(&self.told).clone()
    }

    /// The person's home, as the keeper was given it.
    pub(crate) fn home(&self) -> Option<&std::path::Path> {
        self.given.home.as_deref()
    }

    /// A newer release looked for on a thread of its own, as a connection opens: not when one
    /// was looked for within the hour. Updates are always wanted in this app for now: it has no
    /// setting for the person to make them themselves yet.
    pub(crate) fn update_soon(self: &Arc<Self>) {
        {
            let mut checked = held(&self.checked);
            if checked.is_some_and(|at| at.elapsed() < LOOK_AGAIN) {
                return;
            }
            *checked = Some(Instant::now());
        }
        let keeper = Arc::clone(self);
        let looked = std::thread::Builder::new()
            .name("localixd-update".into())
            .spawn(move || keeper.update());
        if let Err(why) = looked {
            warn(&format!("no update check (no thread: {why})"));
        }
    }

    /// `change` made to what is told; the listeners told when it changed anything.
    fn tell(&self, change: impl FnOnce(&mut Told)) {
        let changed = {
            let mut told = held(&self.told);
            let before = told.clone();
            change(&mut told);
            *told != before
        };
        if changed {
            let listeners = held(&self.changed).clone();
            for listener in listeners {
                listener();
            }
        }
    }

    /// The copy a connection starts, looked for on the login shell's `path` and in the home;
    /// when there is none, the latest release installed. Runs as long as an install does: never
    /// on the window's thread.
    pub(crate) fn ready(&self, path: Option<&OsStr>) -> Result<Found, String> {
        let found = match self.found(path) {
            Some(found) => found,
            None => self.installed(path)?,
        };
        self.tell(|told| told.used = Some(found.clone()));
        Ok(found)
    }

    /// The copy a connection would start now, looked for and never installed.
    pub(crate) fn look(&self, path: Option<&OsStr>) -> Option<Found> {
        let found = self.found(path);
        self.tell(|told| told.used.clone_from(&found));
        found
    }

    /// The first look as the app starts: `looking` told until it is done.
    pub(crate) fn first_look(&self, path: Option<&OsStr>) -> Option<Found> {
        let found = self.look(path);
        self.tell(|told| told.looking = false);
        found
    }

    fn found(&self, path: Option<&OsStr>) -> Option<Found> {
        if let Some(named) = &self.given.named {
            let program = PathBuf::from(named);
            let version = self.versions.of(&program);
            return Some(Found {
                program,
                version,
                from: Origin::Named,
            });
        }
        let home = self.given.home.as_deref();
        let bins = home.map(find::bins);
        if let Some(bins) = &bins {
            kept::linked(bins);
        }
        let places = find::places(path, home);
        find::first(places, bins.as_deref(), self.given.needs, |program| {
            self.versions.of(program)
        })
    }
}

#[cfg(test)]
#[path = "keeper_tests.rs"]
mod tests;
