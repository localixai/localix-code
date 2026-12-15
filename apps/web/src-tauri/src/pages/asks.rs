//! What the ui asks of a page through the shell's commands (TERM-136; `tauri-pages.ts`), the same
//! on every system: how many pages it may hold, where one is placed (`PagePlace`, with the revision
//! that orders places), a size of its own (`PageSize`) and where `page_go` goes. Pure.

use serde::Deserialize;

use super::geometry::Rect;

/// The most pages one app keeps at once: past it a new one is refused, never an old one closed.
pub(crate) const MOST_PAGES: usize = 64;

/// The ui's place (`PagePlace`), in CSS pixels from the top-left of the app's web view.
#[derive(Debug, Clone, Copy, Deserialize)]
pub(crate) struct Place {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    pub(crate) revision: u64,
}

impl Place {
    /// The place's rectangle.
    pub(crate) const fn rect(self) -> Rect {
        Rect {
            x: self.x,
            y: self.y,
            width: self.width,
            height: self.height,
        }
    }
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
