//! The small window over other apps (`crate::anywhere`) as Localix Code's own windows have it (TERM-203, TERM-207): it is one more
//! window of this app, made and closed by the person's switch. Here is what the chat's windows ask of it, who is told that the
//! chat comes home, and which app is in front. The way between
//! Localix Code's own window and the other apps is `front`. The one of an earlier release, which was a program of its own, is
//! ended (`old`).

pub(super) mod front;
mod old;

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use localix_macos::{apps, microphone};
use serde::Serialize;
use tauri::{AppHandle, Emitter as _, Manager as _, State, WebviewWindow, Window, WindowEvent};

use super::keeper::held;
use super::{presence, windows};
use crate::anywhere::{Anywhere, CARD, Home, Now, Rect, on_screen};

/// What one window hears: it is to show this chat and say where that stands.
const HOME: &str = "wing://home";
/// What the window in front hears as the shortcut is pressed there: its chat goes on over the app the person was in.
const FOLDS: &str = "wing://folds";
/// Localix Code's Settings at the languages that can be spoken, as its own links open a place there.
const VOICES: &str = "ai.localix.code://settings/voice";
/// How the pages hear of a link of the app's own (`tauri-returns.ts`).
const LINK: &str = "deep-link://new-url";

/// How it stood as the app was started.
#[derive(Serialize)]
pub(crate) struct There {
    before: bool,
}

/// What is known of it.
#[derive(Default)]
pub(crate) struct Wing {
    /// It had been made on this computer before this start of the app.
    before: AtomicBool,
    /// The window that had the focus last.
    last: Mutex<Option<String>>,
}

/// From the app's start, whether the person has the window on or not: the app they were in is known then as it is turned on.
pub(super) fn begin(app: &AppHandle) {
    old::ends(app);
    let state = app.state::<Wing>();
    (state.before).store(Anywhere::was_on(app), Ordering::Relaxed);
    front::begin(app);
    let heard = app.clone();
    apps::follow_front(Box::new(move |own| {
        heard.state::<Anywhere>().fronts(own);
        front::minds(&heard);
    }));
}

/// Which window was in front last, and that the small one is closed.
pub(super) fn of_window(window: &Window, event: &WindowEvent) {
    let (app, label) = (window.app_handle(), window.label());
    match event {
        WindowEvent::Focused(true) if label != CARD => {
            *held(&app.state::<Wing>().last) = Some(label.to_owned());
        }
        WindowEvent::Destroyed if label == CARD => {
            let app = app.clone();
            // Its name is free only once this is over.
            tauri::async_runtime::spawn(async move {
                let shell = app.clone();
                if let Err(why) = app.run_on_main_thread(move || {
                    localix_steady::steady(|| shell.state::<Anywhere>().closed(&shell));
                }) {
                    eprintln!("the small window: the app is ending: {why}");
                }
            });
        }
        _ => {}
    }
}

/// Localix Code's window in front, else the one that was last, else its first.
fn window(app: &AppHandle) -> Option<WebviewWindow> {
    let last = held(&app.state::<Wing>().last).clone();
    windows::in_front(app)
        .or_else(|| app.get_webview_window(&last?))
        .or_else(|| windows::first(app))
}

/// Has that window show the chat; `front`, it comes in front first, and the windows put away come back.
pub(super) fn home(app: &AppHandle, home: Home, front: bool) {
    let Some(window) = window(app) else { return };
    if front {
        front::comes(app, &window);
    }
    if let Err(why) = app.emit_to(window.label(), HOME, home) {
        eprintln!("the small window: the page was not told of its chat: {why}");
    }
}

/// Has the window in front turn its chat into the small one.
pub(super) fn folds(app: &AppHandle) {
    let told = window(app).map(|window| app.emit_to(window.label(), FOLDS, ()));
    if let Some(Err(why)) = told {
        eprintln!("the small window: the page was not told of the shortcut: {why}");
    }
}

/// Shows the languages that can be spoken in Localix Code's Settings.
pub(super) fn voices(app: &AppHandle) {
    match tauri::Url::parse(VOICES) {
        Ok(url) => presence::opened(app, &[url]),
        Err(why) => eprintln!("the small window: {VOICES} is no address: {why}"),
    }
    if let Err(why) = app.emit(LINK, [VOICES]) {
        eprintln!("the small window: the page was not told of the place: {why}");
    }
}

/// `at` in the page of `window`, on the screens; none, that window is out of sight, or it is no place.
fn place(window: &WebviewWindow, at: Rect) -> Option<Rect> {
    if !window.is_visible().ok()? || window.is_minimized().ok()? {
        return None;
    }
    // The page fills its window, under the system's buttons too, and a pixel of it is a point.
    let corner = window.inner_position().ok()?;
    let corner = corner.to_logical::<f64>(window.scale_factor().ok()?);
    on_screen((corner.x, corner.y), at)
}

/// Whether there is one, and whether the person had it on here before this start: what was chosen then is kept apart by that
/// from what nobody ever chose.
#[tauri::command]
pub(crate) fn wing_there(state: State<'_, Wing>) -> There {
    There {
        before: state.before.load(Ordering::Relaxed),
    }
}

/// The person's switch, told as each page starts too.
#[tauri::command]
pub(crate) fn wing_on(app: AppHandle, on: bool) -> Result<(), String> {
    app.state::<Anywhere>().turn(&app, on)
}

/// The chat stands there in the page that says so: the small window's next showing begins there.
#[tauri::command]
pub(crate) fn wing_from(window: WebviewWindow, state: State<'_, Anywhere>, at: Rect) {
    state.from(place(&window, at));
}

/// Opens it over the app the person was in before Localix Code, which has the front again; the windows here stay where they are.
#[tauri::command]
pub(crate) fn wing_open(app: AppHandle) {
    if app.state::<Anywhere>().is_on() {
        apps::give_back(Box::new(move || app.state::<Anywhere>().open()));
    }
}

/// It goes to that place in the page, where its chat stands, and is gone; none, it fades where it is.
#[tauri::command]
pub(crate) fn wing_lands(window: WebviewWindow, state: State<'_, Anywhere>, at: Option<Rect>) {
    state.lands(at.and_then(|at| place(&window, at)));
}

/// Whether the system lets the app hear the microphone: it asks the person the first time, and this waits for their word.
#[tauri::command]
pub(crate) async fn microphone_heard() -> Result<bool, String> {
    let (tell, told) = tokio::sync::oneshot::channel();
    let tell = Mutex::new(Some(tell));
    microphone::ask(Box::new(move |is| {
        if let Some(tell) = held(&tell).take() {
            // Nobody waits any more where the page is gone.
            let _ = tell.send(is);
        }
    }));
    told.await.map_err(|why| why.to_string())
}

/// Shows where the person lets the app hear it.
#[tauri::command]
pub(crate) fn microphone_settings() {
    microphone::settings();
}

/// What is open in the window that tells it, which is the one in front, or was last.
#[tauri::command]
pub(crate) fn wing_now(state: State<'_, Anywhere>, now: Now) {
    state.opened(now);
}
