//! The app's updater while it runs: looks for the manifest when the app starts and each time it
//! comes back to the front (at most once every six hours, [`offer::due`]) and when the person asks,
//! on a thread of its own; takes a manifest only when it checks ([`manifest::decode`]); keeps it;
//! has the servers bring their updates in ([`servers`]); and tells the page where it all stands
//! (`update://state`). Nothing here runs on a timer.

use std::io::Read as _;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Emitter as _, Wry};

use super::manifest::{self, Manifest, Phone as _};
use super::offer;
use super::record::Record;
use super::servers;
use super::status::{AppState, Finish, UpdateView, offered};
use super::store;
use super::trust::{MANIFEST_URL, RELEASE_KEY, TEST_BUILD};
use crate::local::manager::Manager;
use crate::local::pins;

/// The most a manifest and its signature may be.
const MANIFEST_LIMIT: u64 = 1024 * 1024;
const SIG_LIMIT: u64 = 16 * 1024;

/// What changes while the app runs.
struct Inner {
    app: AppState,
    checking: bool,
    error: Option<String>,
}

/// The updater, kept in the app's state.
pub struct Updater {
    /// The app, for its version, its events and the Kotlin side.
    pub app: AppHandle<Wry>,
    /// Where it keeps its files: `u/` in the app's files folder.
    pub dir: PathBuf,
    inner: Mutex<Inner>,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_secs())
}

impl Updater {
    /// The updater of the app whose files folder is `files`; the manifest kept there was taken
    /// when the servers' manager was made.
    pub fn new(app: AppHandle<Wry>, files: &str) -> Self {
        let dir = PathBuf::from(files).join("u");
        let version = app.package_info().version.to_string();
        let state = store::manifest()
            .and_then(|m| m.android().map(|app| offered(&version, app)))
            .unwrap_or(AppState::Current);
        let state = super::apk::ready_or(&dir, store::manifest().as_ref(), state);
        Self {
            app,
            dir,
            inner: Mutex::new(Inner {
                app: state,
                checking: false,
                error: None,
            }),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// The app's own version.
    pub fn version(&self) -> String {
        self.app.package_info().version.to_string()
    }

    /// Where it all stands.
    pub fn view(&self) -> UpdateView {
        let inner = self.lock();
        UpdateView {
            version: self.version(),
            app: inner.app.clone(),
            auto: Some(store::auto()),
            checking: inner.checking,
            checked: Record::read(&self.dir).checked,
            error: inner.error.clone(),
            signed: !RELEASE_KEY.trim().is_empty(),
            finish: Finish::Installer,
        }
    }

    /// Tells the page where it all stands.
    pub fn tell(&self) {
        drop(self.app.emit("update://state", self.view()));
    }

    /// Sets the app's update and tells the page.
    pub fn set_app(&self, state: AppState) {
        self.lock().app = state;
        self.tell();
    }

    /// The app's update now.
    pub fn app_state(&self) -> AppState {
        self.lock().app.clone()
    }

    /// Looks for the manifest when it is due or `forced`, on a thread of its own; when it is not
    /// due, the servers still bring in what the held manifest offers.
    pub fn look(self: &Arc<Self>, manager: &Arc<Manager>, forced: bool) {
        let due = forced || offer::due(Record::read(&self.dir).checked, now());
        {
            let mut inner = self.lock();
            if inner.checking {
                return;
            }
            inner.checking = due;
        }
        let updater = Arc::clone(self);
        let manager = Arc::clone(manager);
        std::thread::spawn(move || {
            if due {
                updater.tell();
                let looked = updater.fetch_and_take();
                {
                    let mut inner = updater.lock();
                    inner.checking = false;
                    inner.error = looked.err();
                }
                updater.tell();
            }
            servers::apply_all(&manager);
            for record in manager.shelf.list() {
                manager.tell(&record.id);
            }
        });
    }

    /// Reads the manifest and its signature, takes it when it checks, and keeps it.
    fn fetch_and_take(&self) -> Result<(), String> {
        let bytes = get(MANIFEST_URL, MANIFEST_LIMIT)?;
        let sig = get(&format!("{MANIFEST_URL}.sig"), SIG_LIMIT)?;
        let sig = String::from_utf8(sig).map_err(|_| "the signature is not text".to_owned())?;
        let held = store::manifest().map(|m| m.serial);
        let taken = manifest::decode(&bytes, &sig, RELEASE_KEY, TEST_BUILD, held)?;
        store::keep(&self.dir, &bytes, &sig).map_err(|e| e.to_string())?;
        let mut record = Record::read(&self.dir);
        record.checked = Some(now());
        record.write(&self.dir).map_err(|e| e.to_string())?;
        let before = pins::current();
        store::hold(taken.clone());
        servers::carry_later(&before, &pins::current());
        self.take_app(&taken);
        Ok(())
    }

    /// The app's update after a new manifest: one under way for the same version stays, and one
    /// ready while its APK is the one the manifest names.
    fn take_app(&self, taken: &Manifest) {
        let fresh = taken
            .android()
            .map_or(AppState::Current, |app| offered(&self.version(), app));
        let mut inner = self.lock();
        let same = |to: &str| matches!(&fresh, AppState::Available { to: new, .. } if new == to);
        let keep = match &inner.app {
            AppState::Downloading { to, .. } | AppState::Asked { to } => same(to),
            // Ready only while the APK kept is the one this manifest names.
            AppState::Ready { to } => {
                same(to)
                    && taken.apk().is_some_and(|apk| {
                        matches!(
                            crate::local::fetch::kept(&apk, &self.dir.join("apk")),
                            Ok(Some(_))
                        )
                    })
            }
            AppState::Current | AppState::Available { .. } | AppState::Failed { .. } => false,
        };
        if !keep {
            inner.app = super::apk::ready_or(&self.dir, Some(taken), fresh);
        }
    }
}

/// How long a look for the manifest may take, so an address that never answers (one Android keeps
/// the app from, a network that drops it) ends the look with why.
const LOOK_LIMIT: Duration = Duration::from_secs(30);

/// Reads `url` whole, refusing more than `limit` bytes.
fn get(url: &str, limit: u64) -> Result<Vec<u8>, String> {
    let config = ureq::Agent::config_builder()
        .timeout_global(Some(LOOK_LIMIT))
        .build();
    let agent = ureq::Agent::new_with_config(config);
    let response = agent
        .get(url)
        .call()
        .map_err(|error| format!("could not read {url}: {error}"))?;
    let mut body = Vec::new();
    response
        .into_body()
        .into_reader()
        .take(limit + 1)
        .read_to_end(&mut body)
        .map_err(|error| format!("could not read {url}: {error}"))?;
    if body.len() as u64 > limit {
        return Err(format!("{url} is larger than a manifest may be"));
    }
    Ok(body)
}
