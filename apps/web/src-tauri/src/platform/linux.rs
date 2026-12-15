//! Linux: a plain window of the page for now, links to the person's own browser.

use tauri::{Builder, Wry};

use super::Platform;

/// The app on Linux.
pub(crate) struct Linux;

impl Platform for Linux {
    fn attach(builder: Builder<Wry>) -> Builder<Wry> {
        builder
    }

    const CAPABILITIES: &'static [&'static str] = &["links"];
}
