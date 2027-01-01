//! What the window's page asks of the shell.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use tauri::{AppHandle, Manager as _, State};

use super::place::Size;
use super::{Anywhere, Home, Theirs};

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

/// The picture of an app, as an address a page can show.
#[tauri::command]
pub(crate) fn anywhere_icon(state: State<'_, Anywhere>, app: Theirs) -> Result<String, String> {
    let png = (state.system.icon)(&app).ok_or("the app has no picture")?;
    Ok(format!("data:image/png;base64,{}", STANDARD.encode(png)))
}

/// The window is left, as it was opened by that `opening`; none, there is nothing more to see of it. `stays`: the page draws its
/// stack in that place at once.
#[tauri::command]
pub(crate) fn anywhere_leave(state: State<'_, Anywhere>, opening: Option<u64>, stays: bool) {
    state.with(|on| on.leave(opening, stays));
}

/// It opens over the app in front, with the chat `from`: `asked`, the person pressed the folded window. Else it takes no
/// keys, and nothing comes of it where it is open already or Localix Code is in front.
#[tauri::command]
pub(crate) fn anywhere_open(state: State<'_, Anywhere>, from: Option<String>, asked: bool) {
    state.with(|on| on.open(from, asked));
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

/// The person goes back to an app a chat was asked in, with that chat.
#[tauri::command]
pub(crate) fn anywhere_bring(shell: AppHandle, app: Theirs, from: String) {
    shell.state::<Anywhere>().bring(&shell, &app, from);
}

/// The window as large as its page drew it; `keys`, it has them; `corner`, it is folded, only to
/// be noticed, and `quiet`, there is nothing in it to notice.
#[tauri::command]
pub(crate) fn anywhere_size(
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

/// Localix Code comes in front with its Settings at the languages that can be spoken.
#[tauri::command]
pub(crate) fn anywhere_voices(app: AppHandle) {
    let voices = app.state::<Anywhere>().system.voices;
    voices(&app);
}
