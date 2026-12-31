//! The window for the app in front, and what the shortcut comes to. How it opens is `on/opens.rs`, where it stands and whether
//! it has the keys `on/stands.rs`, and how it goes with Localix Code `on/homes.rs`.

mod homes;
mod opens;
mod stands;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use localix_desk::Desk;
use localix_steady::steady;
use serde_json::json;
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::{AppHandle, Manager as _, WebviewUrl, WebviewWindowBuilder};

use super::chat::From;
use super::heard::hears;
use super::hold::{HOLD, Hold, Let};
use super::now::Now;
use super::place::{Corner, Rect, Size};
use super::sight::Sight;
use super::turns::Turns;
use super::{CARD, Manner, System, later, tell};

pub(super) struct On {
    /// Each window that is worked in, by the number of the opening it was looked at for: until the page gives it back.
    desks: HashMap<u64, Arc<dyn Desk>>,
    system: System,
    app: AppHandle,
    /// Where the agent works with no project open.
    folder: PathBuf,
    /// Which of them the window is open over.
    turns: Turns,
    /// Whether it may be seen, by who is in front.
    sight: Sight,
    /// Where the chat stands that it comes out of next.
    from: Option<From>,
    /// The window may be shown: where the person is was looked at, or why it was not is said.
    stands: bool,
    /// The room of the screen they were on last.
    area: Option<Rect>,
    /// Where in that room its lower right corner is, and the file that is kept in.
    corner: Corner,
    kept: PathBuf,
    /// It was shown open and not hidden since: a press of the shortcut goes by what the person sees.
    seen: bool,
    /// Its size as last drawn, and how it stood folded.
    size: Size,
    folded: Manner,
    /// Its page has it drawn folded: it is seen so whenever it may be.
    rests: bool,
    /// The app has its keys for a moment: something is done there.
    aside: bool,
    /// How often it had them so far: what ends an earlier time ends no later one.
    asides: u64,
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
        let folder = app.path().app_cache_dir().map_err(|why| why.to_string())?;
        let folder = folder.join("talks");
        std::fs::create_dir_all(&folder).map_err(|why| why.to_string())?;
        let kept = app.path().app_config_dir().map_err(|why| why.to_string())?;
        let kept = kept.join("corner.json");
        let page = WebviewUrl::App("index.html?card=1".into());
        let window = WebviewWindowBuilder::new(app, CARD, page)
            .title("Localix Wing")
            .visible(false)
            .focused(false)
            .decorations(false)
            .transparent(true)
            .skip_taskbar(true)
            .accept_first_mouse(true)
            // What is dropped on it is its page's to take, as in the app's windows (`drop.rs`).
            .disable_drag_drop_handler()
            // The page works the person's apps for every chat, folded or never opened too, and the system would put a page nobody sees
            // to sleep: a call would wait for the person to open the window.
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
            desks: HashMap::new(),
            system,
            app: app.clone(),
            folder,
            turns: Turns::default(),
            sight: Sight::of((system.front)()),
            from: None,
            stands: false,
            area: None,
            // None yet, or none that can be read: the screen's own corner.
            corner: (std::fs::read(&kept).ok())
                .and_then(|kept| serde_json::from_slice(&kept).ok())
                .unwrap_or_default(),
            kept,
            seen: false,
            size: Size::default(),
            folded: Manner::Quiet,
            rests: false,
            aside: false,
            asides: 0,
            keys,
            takes: false,
            hears: false,
            called: false,
            hold: Hold::default(),
        })
    }

    /// What is open changed: the page makes its next session ready for it.
    pub(super) fn now(&self, now: &Now) {
        tell(&self.app, "anywhere://now", now.told(&self.folder));
    }

    /// The page is there anew, and holds nothing of what the last one did.
    pub(super) fn fresh(&mut self) {
        self.leave(self.turns.front(), false);
        self.desks.clear();
        self.hears = true;
        if std::mem::take(&mut self.called) {
            self.open(None, true);
        }
    }

    /// It is called from Localix Code, which has just given the front back: it opens, whatever stands.
    pub(super) fn call(&mut self) {
        // The system has not told of that app yet.
        self.sight.other();
        self.called = !self.hears;
        if self.hears {
            self.open(None, true);
        }
    }

    pub(super) fn desk(&self, desk: u64) -> Option<Arc<dyn Desk>> {
        self.desks.get(&desk).map(Arc::clone)
    }

    /// The page asks nothing more of that window.
    pub(super) fn release(&mut self, desk: u64) {
        self.desks.remove(&desk);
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
        // In sight without the keys, the person is in the app: they come back to it from there.
        let seen = self.seen && self.keys.load(Ordering::Relaxed);
        let folds = shuts(self.turns.front().is_some(), self.stands, seen);
        let press = self.hold.down(folds);
        if !folds {
            self.open(None, true);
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
        tell(&self.app, "anywhere://held", json!({ "is": is }));
    }

    fn folds(&mut self) {
        let looked = self.stands;
        // Its page never heard of one that was still being looked at.
        if let Some(desk) = self.turns.front().filter(|_| !looked) {
            self.release(desk);
        }
        // The page says what stays of it.
        tell(&self.app, "anywhere://closed", ());
        if !looked {
            self.leave(self.turns.front(), false);
        }
    }
}

impl Drop for On {
    fn drop(&mut self) {
        self.desks.clear();
        let (over, app) = (self.system.over, self.app.clone());
        does(&self.app, move || {
            over.hide();
            over.gone();
            if let Some(Err(why)) = app.get_webview_window(CARD).map(|card| card.destroy()) {
                eprintln!("Localix Wing: the window did not close: {why}");
            }
        });
    }
}

/// Whether a press of the shortcut shuts the window, or opens one. One that is `open` and was `looked` for but is not `seen`
/// is no window to the person, whatever its page is at: a text was being put in, or the page never drew it. It is opened
/// anew. One that only says why it could not open is over nothing, and goes by what is seen too.
const fn shuts(open: bool, looked: bool, seen: bool) -> bool {
    if looked { seen } else { open }
}

/// Has the system do that with the window: at once, on the main thread.
fn does(app: &AppHandle, work: impl FnOnce() + Send + 'static) {
    if let Err(why) = app.run_on_main_thread(|| {
        steady(work);
    }) {
        eprintln!("Localix Wing: the window was not moved: {why}");
    }
}

#[cfg(test)]
mod tests {
    use super::shuts;

    #[test]
    fn the_shortcut_goes_by_what_is_seen() {
        assert!(!shuts(false, false, false));
        // Still being looked for: the person thinks better of it.
        assert!(shuts(true, false, false));
        assert!(shuts(true, true, true));
        // A text did not go in and nobody showed the window after.
        assert!(!shuts(true, true, false));
        // It says why it could not open, over nothing: pressed again it folds, and opens over the app they have gone to since.
        assert!(shuts(false, true, true));
        assert!(!shuts(false, true, false));
    }
}
