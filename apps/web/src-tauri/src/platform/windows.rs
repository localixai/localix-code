//! Windows: a plain window of the page for now, links to the person's own browser.

use tauri::{Builder, Wry};

use super::Platform;

/// The app on Windows.
pub(crate) struct Windows;

impl Platform for Windows {
    fn attach(builder: Builder<Wry>) -> Builder<Wry> {
        builder
    }

    const CAPABILITIES: &'static [&'static str] = &["links"];
}
