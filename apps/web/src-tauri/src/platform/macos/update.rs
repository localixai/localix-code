//! The app's own updates on this Mac, from the product's one channel (`localix-code-update`):
//! the signed manifest looked for when the app starts, when it comes back to the front (at most
//! every six hours) and when the person asks; a newer app for this Mac's platform fetched and made
//! ready at once, as the person works (`stage.rs`); and on their word put in the app's place
//! whole, the app started again as it (`place.rs`). Opened from where it could not be updated, it
//! first offers to move to Applications (`moving.rs`). Nothing looks on a timer.
//!
//! `Updater` is the one owner of where that stands (the channel's `UpdateView`); the page reads it
//! through the commands (`commands.rs`) and the `update://state` event. A manifest is taken only
//! when it checks, is kept with its signature (`manifest.json`, checked again at the next start)
//! so an older one is never taken after it, and the last look's time is kept beside it.

pub(crate) mod commands;
pub(crate) mod moving;
pub(crate) mod place;
pub(crate) mod stage;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use localix_code_update::manifest::{self, AppRelease, Manifest};
use localix_code_update::status::{AppState, Finish, UpdateView, offered};

use super::keeper::fetch::{self, Reach};
use super::keeper::held;
use place::Again;

/// How long the manifest and its signature may take.
const LOOK_MOST: Duration = Duration::from_secs(30);

/// What the updater works with: given whole, so a test names its own folder, channel and app.
pub(crate) struct Given {
    /// This app's version.
    pub(crate) current: String,
    /// Where it keeps the manifest, the last look and an update made ready.
    pub(crate) dir: PathBuf,
    /// Where the manifest is; its signature is beside it with `.sig` added.
    pub(crate) url: String,
    /// The key it trusts, as an SSH public key line; empty in an app that takes no update.
    pub(crate) key: String,
    /// Whether plain `http` is read (a dev build's Mac).
    pub(crate) plain_http: bool,
    /// The manifest's name of this Mac's platform.
    pub(crate) platform: Option<String>,
    /// Where the app is, or why it does not replace itself.
    pub(crate) place: fn() -> Result<PathBuf, String>,
    /// Whether a bundle made ready is whose it must be.
    pub(crate) trusted: fn(&Path) -> Result<(), String>,
}

struct Inner {
    app: AppState,
    checking: bool,
    error: Option<String>,
    held: Option<Manifest>,
    /// When the manifest was last read whole, in seconds since the epoch.
    checked: Option<u64>,
}

/// The part told each time where updates stand changes.
type Listener = Arc<dyn Fn() + Send + Sync>;

/// The app's updater on this Mac.
pub(crate) struct Updater {
    given: Given,
    inner: Mutex<Inner>,
    changed: OnceLock<Listener>,
    /// Set while a download or the swap runs, so a second press does nothing.
    busy: AtomicBool,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_secs())
}

impl Updater {
    /// The updater of `given`, with the manifest it kept checked again: an update already made
    /// ready for it is ready at once.
    pub(crate) fn new(given: Given) -> Self {
        let kept = std::fs::read(given.dir.join("manifest.json")).ok();
        let sig = std::fs::read_to_string(given.dir.join("manifest.json.sig")).ok();
        let manifest = kept.zip(sig).and_then(|(bytes, sig)| {
            manifest::decode(&bytes, &sig, &given.key, given.plain_http, None).ok()
        });
        let checked = std::fs::read_to_string(given.dir.join("checked")).ok();
        let updater = Self {
            given,
            inner: Mutex::new(Inner {
                app: AppState::Current,
                checking: false,
                error: None,
                held: None,
                checked: checked.and_then(|text| text.trim().parse().ok()),
            }),
            changed: OnceLock::new(),
            busy: AtomicBool::new(false),
        };
        if let Some(manifest) = manifest {
            updater.take(manifest);
        }
        updater
    }

    /// `changed`, the one listener, is called whenever what [`Updater::view`] answers changed.
    pub(crate) fn on_change(&self, changed: Listener) {
        let _ = self.changed.set(changed);
    }

    fn tell(&self, change: impl FnOnce(&mut Inner)) {
        change(&mut held(&self.inner));
        if let Some(listener) = self.changed.get() {
            listener();
        }
    }

    fn signed(&self) -> bool {
        !self.given.key.trim().is_empty()
    }

    fn reach(&self) -> Reach {
        Reach {
            plain_http: self.given.plain_http,
            most_bytes: None,
        }
    }

    /// Where updates stand, as the page reads it.
    pub(crate) fn view(&self) -> UpdateView {
        let inner = held(&self.inner);
        UpdateView {
            version: self.given.current.clone(),
            app: inner.app.clone(),
            checking: inner.checking,
            checked: inner.checked,
            error: inner.error.clone(),
            signed: self.signed(),
            finish: Finish::Restart,
        }
    }

    /// This Mac's app in the manifest held.
    fn release(&self) -> Option<AppRelease> {
        let inner = held(&self.inner);
        let platform = self.given.platform.as_deref()?;
        inner.held.as_ref()?.app(platform).cloned()
    }

    /// Looks for the manifest when it is due or `forced`, on a thread of its own; then fetches a
    /// newer app it offers, one offered before too. Nothing in a build that takes no update.
    pub(crate) fn look(self: &Arc<Self>, forced: bool) {
        if !self.signed() {
            return;
        }
        let due = {
            let mut inner = held(&self.inner);
            let due = forced || localix_code_update::due(inner.checked, now());
            let waits = matches!(inner.app, AppState::Available { .. });
            if inner.checking || !(due || waits) {
                return;
            }
            inner.checking = due;
            due
        };
        let updater = Arc::clone(self);
        let looked = std::thread::Builder::new()
            .name("app-update".into())
            .spawn(move || {
                if due {
                    let read = updater.check();
                    updater.tell(|inner| {
                        inner.checking = false;
                        inner.error = read.err();
                    });
                }
                if matches!(held(&updater.inner).app, AppState::Available { .. }) {
                    updater.fetch_app();
                }
            });
        if looked.is_err() {
            held(&self.inner).checking = false;
        }
    }

    /// Reads the manifest and its signature, takes it when it checks, and keeps it.
    pub(crate) fn check(&self) -> Result<(), String> {
        self.tell(|_| ());
        let dir = &self.given.dir;
        let url = &self.given.url;
        let bytes = fetch::text_reached(url, dir, LOOK_MOST, self.reach())?;
        let sig = fetch::text_reached(&format!("{url}.sig"), dir, LOOK_MOST, self.reach())?;
        let serial = held(&self.inner).held.as_ref().map(|m| m.serial);
        let key = &self.given.key;
        let taken = manifest::decode(bytes.as_bytes(), &sig, key, self.given.plain_http, serial)?;
        let at = now();
        keep(dir, bytes.as_bytes(), &sig, at).map_err(|why| format!("{}: {why}", dir.display()))?;
        held(&self.inner).checked = Some(at);
        self.take(taken);
        Ok(())
    }

    /// The app's update after `taken`: one under way or ready for the same version stays, one
    /// already made ready on disk is ready, and an update no longer offered is dropped.
    fn take(&self, taken: Manifest) {
        let platform = self.given.platform.clone().unwrap_or_default();
        let fresh = taken
            .app(&platform)
            .map_or(AppState::Current, |app| offered(&self.given.current, app));
        let ready_on_disk = taken
            .app(&platform)
            .is_some_and(|app| stage::is_release(&stage::staged(&self.given.dir), app).is_ok());
        self.tell(|inner| {
            let same =
                |to: &str| matches!(&fresh, AppState::Available { to: new, .. } if new == to);
            let keep = match &inner.app {
                AppState::Downloading { to, .. } | AppState::Ready { to } => same(to),
                _ => false,
            };
            if !keep {
                inner.app = match fresh {
                    AppState::Available { to, .. } if ready_on_disk => AppState::Ready { to },
                    other => other,
                };
            }
            inner.held = Some(taken);
        });
        if matches!(held(&self.inner).app, AppState::Current) {
            let _ = std::fs::remove_dir_all(stage::staging(&self.given.dir));
        }
    }

    /// The newer app fetched and made ready; on a failure the state says why.
    pub(crate) fn fetch_app(&self) {
        let Some(release) = self.release() else {
            return;
        };
        if self.busy.swap(true, Ordering::SeqCst) {
            return;
        }
        let to = release.version.clone();
        let downloading = |done: f64| AppState::Downloading {
            to: to.clone(),
            done,
        };
        self.tell(|inner| inner.app = downloading(0.0));
        let told = Mutex::new(0u64);
        let heard = |got: u64| {
            let mille = got.min(release.size) * 1000 / release.size.max(1);
            let changed = std::mem::replace(&mut *held(&told), mille) != mille;
            if changed {
                self.tell(|inner| inner.app = downloading(mille as f64 / 1000.0));
            }
        };
        let staged = stage::stage(
            &release,
            self.reach(),
            &self.given.dir,
            self.given.trusted,
            &heard,
        );
        let state = match staged {
            Ok(_) => AppState::Ready { to: to.clone() },
            Err(why) => AppState::Failed {
                to: Some(to.clone()),
                why,
            },
        };
        self.tell(|inner| inner.app = state);
        self.busy.store(false, Ordering::SeqCst);
    }

    /// The update made ready put in the app's place. Answers how the app starts again, for the
    /// caller to run as the app ends; the app that runs is the old one until it does.
    pub(crate) fn apply(&self) -> Result<Again, String> {
        let AppState::Ready { to } = held(&self.inner).app.clone() else {
            return Err("No update is ready.".into());
        };
        if self.busy.swap(true, Ordering::SeqCst) {
            return Err(format!("Localix Code {to} is being installed."));
        }
        let placed = (self.given.place)().and_then(|place| {
            place::swap(&stage::staged(&self.given.dir), &place)?;
            Ok(Again {
                old: place::aside(&place),
                place,
            })
        });
        if let Err(why) = &placed {
            self.busy.store(false, Ordering::SeqCst);
            let why = why.clone();
            self.tell(|inner| inner.app = AppState::Failed { to: Some(to), why });
        }
        placed
    }
}

/// A checked manifest's bytes and signature kept in `dir` with `at`, the time of the look, each
/// file written aside and then given its name.
fn keep(dir: &Path, bytes: &[u8], sig: &str, at: u64) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let at = at.to_string();
    let files = [
        ("manifest.json", bytes),
        ("manifest.json.sig", sig.as_bytes()),
        ("checked", at.as_bytes()),
    ];
    for (name, body) in files {
        let aside = dir.join(format!("{name}.part"));
        std::fs::write(&aside, body)?;
        std::fs::rename(aside, dir.join(name))?;
    }
    Ok(())
}

#[cfg(test)]
#[path = "update_tests.rs"]
mod tests;
