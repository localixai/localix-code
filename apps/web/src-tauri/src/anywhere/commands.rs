//! What the window's page asks of the shell.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use localix_desk::{How, Leave, Put};
use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager as _, State};
use tokio::sync::oneshot;

use super::place::Size;
use super::{Anywhere, Home, on_main};

/// The page gave the window back, or it was never looked at.
const GONE: &str = "the window is no longer open";

/// So long a menu that was opened in the app is left open for what is picked there next.
const MENU_MS: u64 = 15_000;

/// The questions of the desk that a page may ask, and whether the app needs its keys for it.
const ASKED: [(&str, bool); 14] = [
    ("again", false),
    ("where", false),
    ("icon", false),
    ("around", false),
    ("outline", false),
    ("commands", false),
    ("picture", false),
    ("chosen", false),
    ("shut", false),
    ("scroll", false),
    ("seek", false),
    ("act", true),
    ("keys", true),
    ("press-command", true),
];

/// Has the system ask the person for what the window needs.
#[tauri::command]
pub(crate) fn write_allow(state: State<'_, Anywhere>, what: Leave) {
    if let Some(desk) = (state.system.desk)() {
        desk.allow(what);
    }
}

/// The window's page is there and hears: it begins with nothing, and what was open before it did is told again.
#[tauri::command]
pub(crate) fn anywhere_hears(state: State<'_, Anywhere>) {
    let now = state.open_now();
    state.with(|on| {
        on.now(&now);
        on.fresh();
    });
}

/// Whether the window is light, and whether that `follows` the system: the glass under the page is the shell's.
#[tauri::command]
pub(crate) fn anywhere_look(state: State<'_, Anywhere>, light: bool, follows: bool) {
    state.system.over.look((!follows).then_some(light));
}

/// The questions that are of no window.
const TOLD: [&str; 4] = ["terms", "tell", "runs", "hears"];

/// A command to an app in its own words (`tell`), what words it has (`terms`), or whether it runs (`runs`). It is done without the app's window: nothing that
/// is done in one waits for it, and nothing the person has before them is touched. `hears` is of this app: whether it may hear the
/// microphone, which the system asks the person the first time.
#[tauri::command]
pub(crate) async fn anywhere_tell(
    app: AppHandle,
    what: String,
    args: Value,
) -> Result<Value, String> {
    let name = TOLD
        .into_iter()
        .find(|name| *name == what)
        .ok_or_else(|| format!("no question is called {what}"))?;
    let desk = (app.state::<Anywhere>().system.desk)().ok_or("no app is told anything here")?;
    let (tell, told) = oneshot::channel();
    desk.ask(name, args, Box::new(move |came| drop(tell.send(came))));
    told.await.map_err(|why| why.to_string())?
}

/// A question about the window that `desk` is of, or something done in it. With `quiet` in `args` the person is not at it:
/// it is done without taking their keys, their pointer or what they have in front, or not at all. What the system shows over
/// every app (`place` is `system`) needs no app's keys, and shuts as any window takes them.
#[tauri::command]
pub(crate) async fn anywhere_ask(
    app: AppHandle,
    desk: u64,
    what: String,
    args: Value,
) -> Result<Value, String> {
    let (name, keys) = ASKED
        .into_iter()
        .find(|(name, _)| *name == what)
        .ok_or_else(|| format!("no question is called {what}"))?;
    let keys = keys && args["quiet"] != true && args["place"] != "system";
    let held = on_main(&app, move |on| {
        let held = on.desk(desk)?;
        let time = if keys { on.aside() } else { 0 };
        Some((held, time))
    })
    .await;
    let (held, time) = held.flatten().ok_or(GONE)?;
    let (tell, told) = oneshot::channel();
    held.ask(name, args, Box::new(move |came| drop(tell.send(came))));
    drop(held);
    let came = told.await.map_err(|why| why.to_string())?;
    if keys && came.as_ref().is_ok_and(|came| came["menu"] == true) {
        // It would shut as the window takes the keys, before anything in it is picked.
        let until = json!({ "within": MENU_MS });
        let shell = app.clone();
        let back = move |_| {
            shell.state::<Anywhere>().with(|on| on.returns(time));
        };
        on_main(&app, move |on| match on.desk(desk) {
            Some(held) => held.ask("shut", until, Box::new(back)),
            None => on.returns(time),
        })
        .await;
    } else if keys {
        on_main(&app, move |on| on.returns(time)).await;
    }
    came
}

/// The window of the app as it looks, a JPEG in base64: refused with `sees` where the system does not let the app see it,
/// and asks the person then, or with `unseen` where there is none to see.
#[tauri::command]
pub(crate) async fn anywhere_shot(app: AppHandle, desk: u64) -> Result<String, String> {
    let desk = on_main(&app, move |on| on.desk(desk)).await;
    let desk = desk.flatten().ok_or("unseen")?;
    if !desk.allowed().sees {
        desk.allow(Leave::Sees);
        return Err("sees".to_owned());
    }
    let (tell, told) = oneshot::channel();
    desk.shot(Box::new(move |shot| drop(tell.send(shot))));
    drop(desk);
    let seen = told.await.ok().flatten().ok_or("unseen")?;
    Ok(STANDARD.encode(seen))
}

/// The window over `desk` is left; none, there is nothing more to see of it. `stays`: the page draws its stack in that
/// place at once.
#[tauri::command]
pub(crate) fn write_leave(state: State<'_, Anywhere>, desk: Option<u64>, stays: bool) {
    state.with(|on| on.leave(desk, stays));
}

/// Nothing more is asked of that window.
#[tauri::command]
pub(crate) fn anywhere_release(state: State<'_, Anywhere>, desk: u64) {
    state.with(|on| on.release(desk));
}

/// It opens over the app in front, with the talk of the desk `from`: `asked`, the person pressed the folded window. Else it takes no
/// keys, and nothing comes of it where it is open already, may not look into that app, or Localix Code is in front. `from` a desk
/// that an app was just opened as from there, it opens as soon as that app is the one in front.
#[tauri::command]
pub(crate) fn anywhere_open(state: State<'_, Anywhere>, from: Option<u64>, asked: bool) {
    state.with(|on| on.open(from, asked));
}

/// The window of an app that was opened, for the page.
#[derive(Serialize)]
pub(crate) struct Gone {
    desk: u64,
    look: Value,
}

/// Opens the app of that name, id or file and takes a desk of its own for its window. It comes in front, under this window, or,
/// `quiet`, stays behind what the person has. From a chat of Localix Code's the window is opened over it by [`anywhere_open`]
/// after. An error is words for the agent.
#[tauri::command]
pub(crate) async fn anywhere_go(
    shell: AppHandle,
    app: String,
    quiet: bool,
) -> Result<Gone, String> {
    let going = on_main(&shell, move |on| on.goes(quiet)).await.flatten();
    let going = going.ok_or("no app can be opened here")?;
    let desk = going.desk;
    let (tell, told) = oneshot::channel();
    let args = json!({ "app": app, "quiet": quiet });
    let answer = Box::new(move |came| drop(tell.send(came)));
    going.held.ask("go", args, answer);
    // Whatever came of it, the window has its place back.
    let came = told.await.unwrap_or_else(|why| Err(why.to_string()));
    let look = came.clone();
    on_main(&shell, move |on| on.went(going, &came)).await;
    look.map(|look| Gone { desk, look })
}

/// The button is down on ground of the page's own, folded or open: the window goes with the pointer until it is let go.
#[tauri::command]
pub(crate) fn anywhere_drag(state: State<'_, Anywhere>) {
    state.system.over.drag();
}

/// The chat goes on in Localix Code, whose window in front, or the last that was, shows it; `front`, it is brought in front for
/// that, as the person asks.
#[tauri::command]
pub(crate) fn anywhere_home(app: AppHandle, session: Option<String>, cwd: String, front: bool) {
    let home = app.state::<Anywhere>().system.home;
    home(&app, Home { session, cwd }, front);
}

/// The app under the window, which opened by its name, has not told of itself: the window says so in its place.
#[tauri::command]
pub(crate) fn anywhere_silent(state: State<'_, Anywhere>, desk: u64) {
    state.with(|on| on.silent(desk));
}

/// The person asks back the window that is worked in.
#[tauri::command]
pub(crate) fn anywhere_bring(state: State<'_, Anywhere>, desk: u64) {
    state.with(|on| on.bring(desk));
}

/// The window as large as its page drew it; `keys`, it has them; `corner`, it is folded, only to
/// be noticed, and `quiet`, there is nothing in it to notice.
#[tauri::command]
pub(crate) fn write_size(
    state: State<'_, Anywhere>,
    width: f64,
    height: f64,
    keys: bool,
    corner: bool,
    quiet: bool,
) {
    let size = Size { width, height };
    state.with(|on| {
        if corner {
            on.corner(size, quiet);
        } else {
            on.show(size, keys);
        }
    });
}

/// Puts `text` in, as `how` says: the window goes out of sight first, so that the app under it has the keys.
#[tauri::command]
pub(crate) async fn write_put(
    app: AppHandle,
    desk: u64,
    text: String,
    how: How,
) -> Result<Put, String> {
    let desk = on_main(&app, move |on| {
        on.yields();
        on.desk(desk)
    })
    .await;
    let desk = desk.flatten().ok_or(GONE)?;
    let (tell, told) = oneshot::channel();
    desk.put(
        &text,
        how,
        Box::new(move |put| {
            // Nobody waits any more where the page is gone.
            let _ = tell.send(put);
        }),
    );
    told.await.map_err(|why| why.to_string())
}

/// Localix Code comes in front with its Settings at the languages that can be spoken.
#[tauri::command]
pub(crate) fn anywhere_voices(app: AppHandle) {
    let voices = app.state::<Anywhere>().system.voices;
    voices(&app);
}
