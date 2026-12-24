//! What the ui asks of a page through the shell's commands (TERM-136; `tauri-pages.ts`), the same
//! on every system: how many pages it may hold, where one is placed (`PagePlace`), a size
//! of its own (`PageSize`) and where `page_go` goes. Pure.

use serde::Deserialize;

use super::geometry::Rect;

/// The most pages one app keeps at once: past it a new one is refused, never an old one closed.
pub(crate) const MOST_PAGES: usize = 64;

/// The ui's place (`PagePlace`), in CSS pixels from the top-left of the app's web view, and what the
/// ui has over the page there, where the system cuts pages for it (the Mac).
#[derive(Debug, Clone, Deserialize)]
pub(crate) struct Place {
    #[serde(flatten)]
    pub(crate) rect: Rect,
    #[cfg(any(target_os = "macos", test))]
    #[serde(default)]
    pub(crate) cuts: Vec<Opening>,
    /// Every press is the ui's: a menu or a dialog waits for its answer.
    #[cfg(any(target_os = "macos", test))]
    #[serde(default)]
    pub(crate) still: bool,
    /// The page is dimmed, as under a dialog.
    #[cfg(any(target_os = "macos", test))]
    #[serde(default)]
    pub(crate) dim: bool,
}

/// An opening in a page for what the ui draws over it (`PageCut`), in the place's own coordinates.
#[cfg(any(target_os = "macos", test))]
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub(crate) struct Opening {
    #[serde(flatten)]
    pub(crate) rect: Rect,
    /// Its corners' radius, in CSS pixels.
    pub(crate) radius: f64,
}

/// A size of a page's own (`PageSize`), in CSS pixels.
#[derive(Debug, Clone, Copy, Deserialize)]
pub(crate) struct Size {
    pub(crate) width: f64,
    pub(crate) height: f64,
}

/// Where `page_go` goes: a step, or an address typed.
#[derive(Debug, Clone, Deserialize)]
#[serde(untagged)]
pub(crate) enum Going {
    Step(Named),
    Address { url: String },
}

/// A step by its name.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Named {
    Back,
    Forward,
    Reload,
    Stop,
}

impl Named {
    /// The step's word, as Android's page view takes it (`PageView.kt`).
    #[cfg(any(target_os = "android", test))]
    pub(crate) const fn word(self) -> &'static str {
        match self {
            Self::Back => "back",
            Self::Forward => "forward",
            Self::Reload => "reload",
            Self::Stop => "stop",
        }
    }
}

#[cfg(test)]
#[path = "asks_tests.rs"]
mod tests;
