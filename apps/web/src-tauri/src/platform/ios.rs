//! iOS, later: the hand's touches through the system's generators and links to the phone's own
//! apps. Nothing of it is built yet; the strategy keeps the road open.

use tauri::{Builder, Wry};

use super::Platform;

/// The app on iOS.
pub(crate) struct Ios;

impl Platform for Ios {
    fn attach(builder: Builder<Wry>) -> Builder<Wry> {
        builder.plugin(tauri_plugin_haptics::init())
    }

    const CAPABILITIES: &'static [&'static str] = &["haptics", "links"];
}
