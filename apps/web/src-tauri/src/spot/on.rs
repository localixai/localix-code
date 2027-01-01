//! The window for the app in front, and what the shortcut comes to. How it opens is `on/opens.rs`, where it stands and whether
//! it has the keys `on/stands.rs`, its shelf `on/shelf.rs`, and how it goes with Localix Code `on/homes.rs`.

mod homes;
mod opens;
mod shelf;
mod stands;

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

use localix_steady::steady;
use serde_json::json;
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::{AppHandle, Manager as _, WebviewUrl, WebviewWindowBuilder};

use super::chat::From;
use super::edge::{Along, Edge, Folded, Point};
use super::heard::hears;
use super::hold::{HOLD, Hold, Let};
use super::now::Now;
use super::place::{Rect, Size};
use super::sight::Sight;
use super::turns::Turns;
use super::{CARD, System, later, tell};

pub(crate) use stands::Leaves;

/// The window folded, as its page drew it.
#[derive(Clone, Copy, Debug)]
struct Rests {
    size: Size,
    at: Folded,
    /// Nothing on it goes on or waits.
    quiet: bool,
}

pub(super) struct On {
    system: System,
    app: AppHandle,
    /// Where the agent works with no project open.
    folder: PathBuf,
    /// Which opening it is open by.
    turns: Turns,
    /// Whether it may be seen, by who is in front.
    sight: Sight,
    /// Where the chat stands that it comes out of next.
    from: Option<From>,
    /// The room of the screen they were on last.
    area: Option<Rect>,
    /// The shelf as its page drew it last: the open window is beside it.
    shelf: Folded,
    /// Since when it is open, and where its foot is by now.
    since: Instant,
    foot: Option<f64>,
    /// Where the person has dragged the open window, until it folds: its lower right corner.
    dragged: Option<Point>,
    /// It was shown open and not hidden since: a press of the shortcut goes by what the person sees.
    seen: bool,
    /// Its size as it was drawn open last.
    size: Size,
    /// Its page has it drawn folded: it is seen so whenever it may be.
    rests: Option<Rests>,
    /// How far along its edge the shelf is, and the file that is kept in.
    along: Along,
    along_kept: PathBuf,
    /// While the shelf is dragged, how far from its middle it was taken.
    taken: Option<f64>,
    /// The window has the keys. Told by it as it gets and loses them, maybe while this is worked on: so by itself.
    keys: Arc<AtomicBool>,
    /// It is to take them as it is shown next.
    takes: bool,
    /// The page is there, and hears what it is told.
    hears: bool,
    /// It was called before the page was there: it opens as that is.
    called: bool,
    /// The shortcut, as it is pressed.
    hold: Hold,
}

impl On {
    pub(super) fn begin(app: &AppHandle, system: System) -> Result<Self, String> {
        let folder = folder(app)?;
        std::fs::create_dir_all(&folder).map_err(|why| why.to_string())?;
        let config = app.path().app_config_dir().map_err(|why| why.to_string())?;
        let along_kept = config.join("shelf.json");
        let page = WebviewUrl::App("index.html?card=1".into());
        let window = WebviewWindowBuilder::new(app, CARD, page)
            .title("Localix Code")
            .visible(false)
            .focused(false)
            .decorations(false)
            .transparent(true)
            .skip_taskbar(true)
            .accept_first_mouse(true)
            // What is dropped on it is its page's to take, as in the app's windows (`drop.rs`).
            .disable_drag_drop_handler()
            // Folded or never opened too it follows the chats: the system would put a page nobody sees to sleep, and an answer or a
            // question would wait for the person to open the window.
            .background_throttling(BackgroundThrottlingPolicy::Disabled)
            .build()
            .map_err(|why| why.to_string())?;
        let keys = Arc::new(AtomicBool::new(false));
        let stands = system.over.stand(&window, hears(app, &keys));
        if !stands {
            let _ = window.destroy();
            return Err("the card has no window".to_owned());
        }
        Ok(Self {
            system,
            app: app.clone(),
            folder,
            turns: Turns::default(),
            sight: Sight::of((system.is_front)()),
            from: None,
            area: None,
            // None yet, or none that can be read: the screen's own corner.
            shelf: Folded {
                edge: Edge::Right,
                span: 0.0,
            },
            since: Instant::now(),
            foot: None,
            dragged: None,
            seen: false,
            size: Size::default(),
            rests: None,
            // None yet: the middle of the edge.
            along: read(&along_kept),
            along_kept,
            taken: None,
            keys,
            takes: false,
            hears: false,
            called: false,
            hold: Hold::default(),
        })
    }

    /// What is open changed: the page makes its next session ready for it.
    pub(super) fn now(&self, now: &Now) {
        tell(&self.app, "spot://now", now.told(&self.folder));
    }

    /// The page is there anew.
    pub(super) fn fresh(&mut self) {
        self.leave(self.turns.front(), Leaves::Goes);
        self.hears = true;
        if std::mem::take(&mut self.called) {
            self.open(true);
        }
    }

    /// It is called from Localix Code, which has just given the front back: it opens, whatever stands.
    pub(super) fn call(&mut self) {
        // The system has not told of that app yet.
        self.sight.other();
        self.called = !self.hears;
        if self.hears {
            self.open(true);
        }
    }

    /// The shortcut went down: a window that is not there opens at once. In Localix Code the chat there turns into it, which is
    /// for that window to begin.
    pub(super) fn press(&mut self) {
        if self.sight.is_code() {
            (self.system.folds)(&self.app);
            let press = self.hold.down(false);
            return self.lasts(press);
        }
        if !self.hears {
            self.called = true;
            return;
        }
        // In sight without the keys, the person is in the app: they come back to it from there. One its page never drew is no
        // window to them, and is opened anew.
        let folds = self.seen && self.keys.load(Ordering::Relaxed);
        let press = self.hold.down(folds);
        if !folds {
            self.open(true);
        }
        self.lasts(press);
    }

    /// Held for long, that press is to speak.
    fn lasts(&self, press: u64) {
        later(&self.app, Some(HOLD), move |on| {
            if on.hold.lasts(press) {
                on.speaks(true);
            }
        });
    }

    /// The shortcut was let go.
    pub(super) fn lift(&mut self) {
        match self.hold.up() {
            Let::Nothing => {}
            Let::Folds => self.folds(),
            Let::Said => self.speaks(false),
        }
    }

    /// The page has its microphone listen while the shortcut `is` held.
    fn speaks(&self, is: bool) {
        tell(&self.app, "spot://held", json!({ "is": is }));
    }

    /// Its page is told, which says what stays of it.
    fn folds(&self) {
        tell(&self.app, "spot://closed", ());
    }
}

impl Drop for On {
    fn drop(&mut self) {
        let (over, app) = (self.system.over, self.app.clone());
        does(&self.app, move || {
            over.hide();
            over.gone();
            if let Some(Err(why)) = app.get_webview_window(CARD).map(|card| card.destroy()) {
                eprintln!("Localix Code: the small window did not close: {why}");
            }
        });
    }
}

/// What was kept there; where nothing is that can be read, as it is at first.
fn read<T: Default + serde::de::DeserializeOwned>(file: &Path) -> T {
    let kept = std::fs::read(file).ok();
    kept.and_then(|kept| serde_json::from_slice(&kept).ok())
        .unwrap_or_default()
}

/// Kept for the next start; what hinders it is said, and nothing else comes of it.
fn keep(file: &Path, what: &impl serde::Serialize) {
    let written = || {
        if let Some(folder) = file.parent() {
            std::fs::create_dir_all(folder)?;
        }
        std::fs::write(file, serde_json::to_vec(what)?)
    };
    if let Err(why) = written() {
        eprintln!("Localix Code: the small window's place was not kept: {why}");
    }
}

/// Where the agent works with no project open.
pub(super) fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let cache = app.path().app_cache_dir().map_err(|why| why.to_string())?;
    Ok(cache.join("talks"))
}

/// Has the system do that with the window: at once, on the main thread.
fn does(app: &AppHandle, work: impl FnOnce() + Send + 'static) {
    if let Err(why) = app.run_on_main_thread(|| {
        steady(work);
    }) {
        eprintln!("Localix Code: the small window was not moved: {why}");
    }
}
