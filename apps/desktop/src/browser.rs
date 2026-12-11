//! The window: a native window of tabs (terminals, files, the board, chats), its strip and side
//! drawn by the system WebView. Web pages are not its: they open in the person's Chrome.

mod account_row;
mod alerts;
#[cfg(target_os = "macos")]
mod alerts_macos;
#[cfg(target_os = "macos")]
mod app_menu;
#[cfg(target_os = "macos")]
mod appkit;
mod capture;
mod carry;
mod carry_zones;
#[cfg(target_os = "macos")]
mod chip;
#[cfg(not(target_os = "macos"))]
#[path = "browser/chip_other.rs"]
mod chip;
mod choice;
mod deck;
mod dialog;
mod file_icons;
mod frame;
mod glide;
mod guard;
mod host;
mod hush;
mod icons;
mod localixd_settings;
#[cfg(target_os = "macos")]
mod menu;
#[cfg(not(target_os = "macos"))]
mod menu_gtk;
#[cfg(target_os = "macos")]
mod motion;
#[cfg(target_os = "macos")]
mod nspanel;
#[cfg(target_os = "macos")]
mod pane;
mod panel;
#[cfg(target_os = "macos")]
mod pasteboard;
mod placement;
mod platform;
mod presence;
#[cfg(target_os = "macos")]
mod presses;
mod scope;
mod session;
mod settings;
mod settings_in;
mod shortcuts;
mod split;
mod status_items;
mod strip;
mod tab_view;
mod term_view;
mod told;
mod tree;
mod updates;
mod welcome;
mod windows;

pub(crate) use account_row::opened as account_page_opened;
pub use account_row::{AccountAsk, AccountTold};
pub use capture::Shot;
pub(crate) use file_icons::{drawing as file_drawing, of as file_picture, table as file_table};
pub use guard::{drawn, loadable};
pub use host::{
    Arranged, Arranging, Asked, Browser, CenterDid, Confirm, Drawn, Dressing, Heard, Ledger, Past,
    Place, Side, TabKind, host,
};
/// Where Localix Code for Chrome is installed from: the agents' pages open in the person's
/// Chrome through it.
pub const CHROME_PAGE: &str = "https://code.localix.ai/chrome";
pub use panel::{Dropped, Loaded, Panel};
pub use platform::trash;
pub(crate) use settings::daemon::{DaemonSettings, held as daemon_settings_held};
pub use strip::{BOARD, FILE, Working, made};
pub use term_view::{
    CarrySeen, Edit, Painted, PaneSeen, Picture, Pointing, Reader, TermAnswer, TermLook, TermProbe,
    TermSeen, TermViews,
};
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub use term_view::{TermPainter, term_picture};
pub use told::{Branch, EntryDid, Leaf, Tree, TreeDid};
pub use updates::notes as release_notes;

/// What localixd told of the person's settings: every one it keeps (as read, or after a
/// change of any client's), or none where it could not be reached. The app's own keys are read
/// from them (`settings_daemon.rs`).
pub fn daemon_settings(prefs: Option<&std::collections::BTreeMap<String, serde_json::Value>>) {
    let held = settings::daemon::held();
    match prefs {
        Some(prefs) => held.told(prefs),
        None => held.unreached(),
    }
}

/// Whether the agents in the window's chats reach its tools: the person's setting (Settings,
/// Agents), on unless they turned it off.
pub fn agents_reach_window() -> bool {
    settings::now().agent_access == settings::AgentAccess::On
}

/// The `PATH` of the person's login shell, which localixd is looked for on: an app started
/// from the Finder or the Dock has only the system's. None when the shell does not answer in
/// time. It asks the shell, which may take seconds: never on the window's thread.
pub fn login_path() -> Option<std::ffi::OsString> {
    crate::agents::login_path().map(std::ffi::OsString::from)
}

/// Why there is no window where `has_display` is false, as the person and the model read it.
pub const NO_WINDOW: &str = "no display";

/// What would give it one.
pub const NO_WINDOW_HINT: &str = " (run under xvfb-run for it)";

/// Whether a window can be shown here: on Linux, WebKitGTK needs an X or Wayland server.
pub fn has_display() -> bool {
    !cfg!(target_os = "linux")
        || std::env::var_os("DISPLAY").is_some()
        || std::env::var_os("WAYLAND_DISPLAY").is_some()
}
