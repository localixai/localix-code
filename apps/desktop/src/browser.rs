//! The window: a native window of tabs (terminals, files, the board, chats), its strip and side
//! drawn by the system WebView. Web pages are not its: they open in the person's Chrome.

mod agents;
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
mod fronts;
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

pub use agents::{
    Launch as AgentLaunch, Resumed as AgentResumed, commands_path, continued as agent_continued,
    fresh_commands_path, known as installed_agents, launch as agent_launch,
    names_session as agent_names_session, pinned as agent_pinned, resumed as agent_resumed,
    runs as agent_runs, started_on as agent_started_on,
};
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

/// How long the app, opening, waits for localixd's first answer before an agent goes on: as
/// long as localixd takes to start and answer.
const RESUME_WAIT: std::time::Duration = std::time::Duration::from_secs(10);

/// Whether a coding agent left running in a terminal goes on in its session there as the app
/// opens again: the person's setting (Settings, Terminal), which localixd keeps, its first
/// answer waited for a while. None: not known (localixd not reached), and nothing goes on by a
/// guess, so one who chose Never is never resumed.
pub fn resumes_agents() -> Option<bool> {
    settings::daemon::held().resumes(RESUME_WAIT)
}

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

/// With `BROWSER_DEBUG` set, `line` on stderr: a driver's timings and navigations, for whoever
/// debugs one.
#[expect(
    clippy::print_stderr,
    reason = "a developer's trace, printed only with BROWSER_DEBUG set (by design)"
)]
fn debug(line: impl FnOnce() -> String) {
    if std::env::var_os("BROWSER_DEBUG").is_some() {
        eprintln!("{}", line());
    }
}
