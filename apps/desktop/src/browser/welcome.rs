//! The app's welcome: what Localix Code is and every place it is in, shown once, over the whole of
//! the first window the app opens, before anything else in it. Its page is a kind's
//! (`Kind::welcome`: the chat's own page marked as the welcome, which draws the one welcome every
//! place of Localix Code shows), so the window names no kind. The window lays it over every view
//! it holds, which stay out of reach beneath it as under a dialog (`Deck::layout`), until the
//! person finishes it, skips it or presses Escape. Then its page says `welcome done`: the window
//! has localixd keep that as the page flag `page.welcome-seen.desktop` (`WELCOME_KEY`), and lets
//! the page go. Whether it was seen is localixd's word alone: until localixd has answered the
//! window shows no welcome, and when the answer comes later it is laid over the main window then
//! (`Deck::welcome_late`), once a run. Where the window cannot lay a page over its others (GTK's
//! column) it shows no welcome of its own, and the chat shows it as before.

use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::Value;
use tao::event_loop::EventLoopProxy;
use wry::{WebView, WebViewBuilder};

use super::frame::{self, Look};
use super::host::Cmd;
use super::settings::daemon::{Kept, held};
use super::tab_view::{build_own, own_page};

/// Whether the window lays the welcome over all it holds: where its views can lie over each other.
pub(super) const OVER_WINDOW: bool = super::platform::OVER_PAGES;

/// Whether the welcome is due: the window can lay it over the rest, and localixd said it was
/// never seen; never on a guess, before localixd has answered.
pub(super) fn due(kept: Option<Kept>) -> bool {
    OVER_WINDOW && kept.is_some_and(|kept| !kept.welcome_seen)
}

/// The welcome was weighed this run, as localixd's answer came: it is never offered twice.
static WEIGHED: AtomicBool = AtomicBool::new(false);

/// What the welcome's page said, as the window hears it.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Said {
    /// It is finished, skipped or put away with Escape.
    Done,
    /// A web link the person followed (where to get another place).
    Open(String),
}

/// What `body`, posted by the welcome's page, means; nothing for what is no concern of the window.
pub(super) fn said(body: &str) -> Option<Said> {
    if body == "welcome done" {
        return Some(Said::Done);
    }
    let action: Value = serde_json::from_str(body.strip_prefix('k')?).ok()?;
    let url = action.get("open")?.as_str()?;
    super::panel::web(url).then(|| Said::Open(url.to_string()))
}

/// The welcome's page, from the first kind that has one.
fn page() -> Option<String> {
    crate::kind::all().iter().find_map(|kind| kind.welcome())
}

/// Whether the welcome is still to be weighed: localixd has not answered yet this run.
pub(super) fn awaited() -> bool {
    !WEIGHED.load(Ordering::Relaxed)
}

/// The welcome's view in `native`, when localixd has answered, it is due and a kind has a page for
/// it: built at once, its place and its stacking the window's (`Deck::layout`). Weighed once a
/// run: after localixd's first answer it is never built again.
pub(super) fn view(
    native: &tao::window::Window,
    proxy: &EventLoopProxy<Cmd>,
) -> Result<Option<WebView>, String> {
    let Some(kept) = held().known() else {
        return Ok(None);
    };
    if WEIGHED.swap(true, Ordering::Relaxed) || !due(Some(kept)) {
        return Ok(None);
    }
    let settings = super::settings::now();
    let Some(page) = page() else {
        return Ok(None);
    };
    let proxy = proxy.clone();
    let builder = own_page(WebViewBuilder::new())
        // The first click in a window that is not the key one reaches the page.
        .with_accept_first_mouse(true)
        // On the window's opaque ground in either look: over the window's other views, a ground
        // the glass let through would show them.
        .with_html(frame::dress(&page, Look::Opaque))
        // The person's fonts, before the page's own script (settings.rs).
        .with_initialization_script(super::settings::look_script(&settings))
        .with_transparent(false)
        .with_ipc_handler(move |posted| match said(posted.body()) {
            Some(Said::Done) => {
                let _ = proxy.send_event(Cmd::Welcomed);
            }
            Some(Said::Open(url)) => {
                let _ = proxy.send_event(Cmd::Link(url));
            }
            None => {}
        });
    build_own(builder, native)
        .map(Some)
        .map_err(|error| error.to_string())
}

#[cfg(test)]
#[path = "welcome_tests.rs"]
mod tests;
