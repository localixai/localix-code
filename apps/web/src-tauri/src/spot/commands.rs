//! What the window's page asks of the shell.

use tauri::{AppHandle, Manager as _, State};

use super::on::{Drawn, Leaves, Opens};
use super::place::Rect;
use super::{Home, Spot};

/// The window's page is there and hears: it begins with nothing, and what was open before it did is told again.
#[tauri::command]
pub(crate) fn spot_hears(state: State<'_, Spot>) {
    let now = state.open_now();
    state.with(|on| {
        on.now(&now);
        on.fresh();
    });
}

/// Whether the window is light, and whether that `follows` the system: the glass under the page is the shell's.
#[tauri::command]
pub(crate) fn spot_look(state: State<'_, Spot>, light: bool, follows: bool) {
    state.system.over.look((!follows).then_some(light));
}

/// The window is left, as it was opened by that `opening`; `how` says what becomes of it.
#[tauri::command]
pub(crate) fn spot_leave(state: State<'_, Spot>, opening: Option<u64>, how: Leaves) {
    state.with(|on| on.leave(opening, how));
}

/// It opens over the app in front, as `how` says. But for a press nothing comes of it where it is open already, and nothing ever where
/// Localix Code is in front.
#[tauri::command]
pub(crate) fn spot_open(state: State<'_, Spot>, how: Opens) {
    state.with(|on| on.open(how));
}

/// Where the page has drawn something, the body of the shelf first: the rest of the window is clear, and the app's under it.
#[tauri::command]
pub(crate) fn spot_parts(state: State<'_, Spot>, drawn: Vec<Rect>) {
    state.system.over.parts(drawn);
}

/// The chat goes on in Localix Code, whose window in front, or the last that was, shows it; `front`, it is brought in front for
/// that, as the person asks.
#[tauri::command]
pub(crate) fn spot_home(app: AppHandle, session: Option<String>, cwd: String, front: bool) {
    let home = app.state::<Spot>().system.home;
    home(&app, Home { session, cwd }, front);
}

/// What the page draws now.
#[tauri::command]
pub(crate) fn spot_stands(state: State<'_, Spot>, drawn: Drawn) {
    state.with(|on| on.stands(drawn));
}

/// Localix Code comes in front with its Settings at the languages that can be spoken.
#[tauri::command]
pub(crate) fn spot_voices(app: AppHandle) {
    let voices = app.state::<Spot>().system.voices;
    voices(&app);
}
