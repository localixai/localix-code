//! The small window over any other app (TERM-190, TERM-207): the chat that is open in Localix Code, in a corner of the screen,
//! a shortcut away. The agent and its session are the page's, which is an ordinary client of localixd; here is what a page cannot do
//! itself: stand over the app in front, and say which one that is. What that app shows is read by nobody, so the system asks the
//! person for no leave.
//!
//! What another system needs of its own is behind a trait, a window that stands over other apps ([`Over`]), and a few calls
//! ([`System`]). It is a window of Localix Code's own (TERM-203), made while the person has
//! it on, which shows the chat that is open there: it comes out of that chat, and goes home to it as Localix Code is in front
//! again. What Localix Code's other windows ask of it is the platform's (on the Mac `platform/macos/wing.rs`).
//!
//! All of it is worked on the main thread alone ([`Anywhere::with`], [`on_main`]): it asks the system about its screens, which
//! waits for that thread, and one that waited for this meanwhile would hold up every chat.

mod chat;
mod commands;
mod edge;
mod heard;
mod hold;
mod now;
mod on;
mod place;
mod sight;
mod turns;

use std::sync::{Mutex, MutexGuard, PoisonError};

use localix_steady::steady;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter as _, Manager as _, WebviewWindow};
use tokio::sync::oneshot;

pub(crate) use chat::on_screen;
pub(crate) use commands::*;
pub(crate) use now::Now;
pub(crate) use place::Rect;

use edge::Point;
use on::On;

/// The card's window, which is none of the person's.
pub(crate) const CARD: &str = "card";
/// The shortcut of the page's table (`key-table.ts`) that is for this.
pub(crate) const KEY: &str = "open-small";

/// How the window stands there.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Manner {
    /// It takes the keys.
    Takes,
    /// The keys stay where they are; without them it hears what the person does in the app under it.
    Stays,
    /// It gives the ones it has back to the app under it, and is as with [`Manner::Stays`] from then on.
    Gives,
    /// Folded to an edge of the screen: it never has any, and stands over every app.
    Folded,
    /// Folded, with nothing to say: it leaves a full screen alone.
    Quiet,
}

/// What the person does while the card is seen.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Heard {
    /// They go to another app.
    Away,
    /// They came to the card: it has the keys.
    Came,
    /// They went from it into the app under it, which has the keys now.
    Went,
    /// They clicked there.
    Touched,
    /// The pointer is over the card at this place of its page, while another app has the keys; none, it is not.
    Points(Option<Point>),
    /// They dragged the open card here.
    Moved(Rect),
    /// The folded one is dragged: where the pointer took it, and where it is now.
    Slides(Point, Point),
    /// It was let go.
    Slid,
    /// It has come home ([`Over::lands`]).
    Landed,
}

/// How a system has a window stand over another app and take the keys while that app stays in front. Each call is made
/// on the main thread.
pub(crate) trait Over: Send + Sync {
    /// Makes `window` one; `heard` is told what the person does while it is seen.
    fn stand(&self, window: &WebviewWindow, heard: Box<dyn Fn(Heard) + Send + Sync>) -> bool;
    /// Shows it there, or moves it: its lower right corner is what stays. `from`: it comes out of that place.
    fn show(&self, at: Rect, manner: Manner, from: Option<Rect>);
    /// It fades out where it is, and another showing of it comes in its place.
    fn fades(&self);
    /// It goes to `at`, or stays, and fades out: told as it is there ([`Heard::Landed`]), if it is not shown again meanwhile.
    fn lands(&self, at: Option<Rect>);
    /// The folded window is drawn here alone, in its page's own points, and takes the pointer nowhere else.
    fn parts(&self, drawn: Vec<Rect>);
    /// The button is down on ground of the page's own: it goes with the pointer until that is let go.
    fn drag(&self);
    /// Out of sight: the keys are the app's in front again.
    fn hide(&self);
    /// Lets go of the window before it is closed.
    fn gone(&self);
    /// Has it light or dark; none, as the system is.
    fn look(&self, light: Option<bool>);
}

/// The chat of the card's, for a window of Localix Code's to show; none, a new one.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct Home {
    session: Option<String>,
    cwd: String,
}

/// An app of the person's, as the system's workspace has it: nothing of what it shows is known.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct Theirs {
    /// The system's id of it, or its name where it has none.
    pub(crate) id: String,
    pub(crate) name: String,
}

/// What a system gives. Each is called on the main thread.
#[derive(Clone, Copy)]
pub(crate) struct System {
    pub(crate) over: &'static dyn Over,
    /// Whether Localix Code is the app in front.
    pub(crate) is_front: fn() -> bool,
    /// The app in front, and where its window stands.
    pub(crate) front: fn() -> Option<(Theirs, Option<Rect>)>,
    /// Has that app come in front, and calls back once it is there; at once, where it does not run.
    pub(crate) bring: fn(&Theirs, Box<dyn FnOnce()>),
    /// That app's picture, a PNG.
    pub(crate) icon: fn(&Theirs) -> Option<Vec<u8>>,
    /// Tells Localix Code's window in front, or the one that was last, that this chat is to be shown there; with the flag it is
    /// brought in front first.
    pub(crate) home: fn(&AppHandle, Home, bool),
    /// Tells Localix Code's window in front that its chat is to go on over the app the person was in.
    pub(crate) folds: fn(&AppHandle),
    /// Shows Localix Code's Settings at the languages that can be spoken.
    pub(crate) voices: fn(&AppHandle),
}

/// The window, once it is made.
pub(crate) struct Anywhere {
    system: System,
    on: Mutex<Option<On>>,
    /// The person has it on. The window that was is closed a moment after it is turned off, and a new one made only then.
    wanted: Mutex<bool>,
    /// What is open in Localix Code's window in front, or was last: told to the page as it begins.
    now: Mutex<Now>,
}

impl Anywhere {
    pub(crate) fn of(system: System) -> Self {
        Self {
            system,
            on: Mutex::default(),
            wanted: Mutex::default(),
            now: Mutex::default(),
        }
    }

    /// Whether it was ever made on this computer: its folder is there from then on.
    pub(crate) fn was_on(app: &AppHandle) -> bool {
        on::folder(app).is_ok_and(|folder| folder.is_dir())
    }

    /// Works on it where it is on. On the main thread.
    fn with<T>(&self, work: impl FnOnce(&mut On) -> T) -> Option<T> {
        held(&self.on).as_mut().map(work)
    }

    /// Makes the window or closes it, as the person has it `on`; nothing where it is so already. On the main thread, as windows
    /// are made there.
    pub(crate) fn turn(&self, app: &AppHandle, on: bool) -> Result<(), String> {
        *held(&self.wanted) = on;
        if !on {
            let last = held(&self.on).take();
            // Outside the lock: closing it calls back.
            drop(last);
            return Ok(());
        }
        if held(&self.on).is_some() || app.get_webview_window(CARD).is_some() {
            return Ok(());
        }
        let made = On::begin(app, self.system)?;
        *held(&self.on) = Some(made);
        Ok(())
    }

    /// The window is closed: a new one takes its place where it was turned on again meanwhile.
    pub(crate) fn closed(&self, app: &AppHandle) {
        let wanted = *held(&self.wanted);
        if wanted && let Err(why) = self.turn(app, true) {
            eprintln!("Localix Code: the small window was not made again: {why}");
        }
    }

    pub(crate) fn is_on(&self) -> bool {
        held(&self.on).is_some()
    }

    /// Opens it over the app that has just come in front of Localix Code, once the page is there.
    pub(crate) fn open(&self) {
        self.with(On::call);
    }

    /// That app comes in front, and the window opens over it with the chat `from`; or, where the app runs no more, over what is in
    /// front: a talk outlives the app it was asked in.
    pub(crate) fn bring(&self, app: &AppHandle, theirs: &Theirs, from: String) {
        let app = app.clone();
        // Outside the lock: it may be called back at once.
        (self.system.bring)(
            theirs,
            Box::new(move || {
                app.state::<Self>().with(|on| {
                    // The system may tell of it only after this.
                    on.other();
                    on.open(Some(from), true);
                });
            }),
        );
    }

    /// Localix Code has come in front, or, not `code`, another app.
    pub(crate) fn fronts(&self, code: bool) {
        self.with(if code { On::came } else { On::other });
    }

    /// The chat stands at `at` in Localix Code: the next showing begins there.
    pub(crate) fn from(&self, at: Option<Rect>) {
        self.with(|on| on.from(at));
    }

    /// The window goes home: to `at`, where the chat stands, or, none, it only fades.
    pub(crate) fn lands(&self, at: Option<Rect>) {
        self.with(|on| on.lands(at));
    }

    /// What is open now: the window goes by it. Nothing where that is what was open.
    pub(crate) fn opened(&self, now: Now) {
        if *held(&self.now) == now {
            return;
        }
        self.with(|on| on.now(&now));
        *held(&self.now) = now;
    }

    fn open_now(&self) -> Now {
        held(&self.now).clone()
    }
}

/// Works on the window from another thread; none, it is off.
async fn on_main<T: Send + 'static>(
    app: &AppHandle,
    work: impl FnOnce(&mut On) -> T + Send + 'static,
) -> Option<T> {
    let (tell, told) = oneshot::channel();
    let shell = app.clone();
    let worked = move || {
        steady(|| drop(tell.send(shell.state::<Anywhere>().with(work))));
    };
    if let Err(why) = app.run_on_main_thread(worked) {
        eprintln!("Localix Code: the small window: the app is ending: {why}");
        return None;
    }
    // Nobody tells where the work failed.
    told.await.ok().flatten()
}

/// Works on the window after `wait`, or, none, as soon as what goes on now is over.
fn later(
    app: &AppHandle,
    wait: Option<std::time::Duration>,
    work: impl FnOnce(&mut On) + Send + 'static,
) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Some(wait) = wait {
            tokio::time::sleep(wait).await;
        }
        on_main(&app, work).await;
    });
}

/// A shortcut of this went `down`, or was let go; false where `id` is another's.
pub(crate) fn pressed(app: &AppHandle, id: &str, down: bool) -> bool {
    if id != KEY {
        return false;
    }
    let does = if down { On::press } else { On::lift };
    app.state::<Anywhere>().with(does);
    true
}

/// Tells the card's page.
fn tell(app: &AppHandle, event: &str, what: impl Serialize + Clone) {
    if let Err(why) = app.emit_to(CARD, event, what) {
        eprintln!("Localix Code: the small window was not told: {why}");
    }
}

fn held<T>(of: &Mutex<T>) -> MutexGuard<'_, T> {
    of.lock().unwrap_or_else(PoisonError::into_inner)
}
