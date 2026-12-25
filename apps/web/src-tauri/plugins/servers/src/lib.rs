//! Localix servers on this phone: a Linux system the app downloads, or carries where a store forbids
//! that, unpacked into its own storage and run under proot, with localixd in it, started on a loopback port
//! the page connects to and kept alive by a foreground service.
//!
//! The pure parts are built and tested on any machine: the plan of steps and what they
//! bring ([`plan`], [`pins`]), how a download of it stands and is told ([`arrival`]), the agent that
//! comes in the system ([`cli`]), what a server holds
//! ([`held`]), the progress ([`progress`]), where each server is, how it moves and what the service
//! says of it ([`live`]), the unpacking ([`unpack`]), the files written into the system and what is
//! read back ([`guest`]), the app's hand inside a server's system, which follows no link there
//! ([`inside`]), the phone's groups named ([`groups`]), this app's device ([`access`]), the proot
//! command ([`proot`]) and the records on disk ([`servers`]). What touches the phone is built for
//! Android alone; elsewhere the plugin is there and does nothing.

// Off Android only the tests use the pure parts; the phone's runtime uses all of them.
#![cfg_attr(not(target_os = "android"), allow(dead_code))]

pub mod access;
pub mod arrival;
pub mod cli;
pub mod groups;
pub mod guest;
pub mod held;
pub mod inside;
pub mod live;
pub mod pins;
pub mod plan;
pub mod progress;
pub mod proot;
pub mod servers;
pub mod unpack;

#[cfg(target_os = "android")]
pub mod bridge;
#[cfg(target_os = "android")]
pub mod carried;
#[cfg(target_os = "android")]
mod commands;
#[cfg(target_os = "android")]
pub mod files;
#[cfg(target_os = "android")]
pub mod lifecycle;
#[cfg(target_os = "android")]
pub mod manager;
#[cfg(target_os = "android")]
pub mod run;
#[cfg(target_os = "android")]
pub mod serve;
#[cfg(target_os = "android")]
pub mod watch;

#[cfg(test)]
mod scratch;

use tauri::Wry;
use tauri::plugin::{Builder, TauriPlugin};

/// Builds the plugin. On Android it registers its Kotlin class (`ServersPlugin.kt`), its handle kept
/// for the Rust side (`bridge`), and answers the page's commands (`commands`).
pub fn init() -> TauriPlugin<Wry> {
    let builder = Builder::new("localix-servers");
    #[cfg(target_os = "android")]
    let builder = builder
        .invoke_handler(commands::handler())
        .setup(|app, api| {
            use tauri::Manager as _;
            let kotlin = api.register_android_plugin("ai.localix.code.servers", "ServersPlugin")?;
            app.manage(bridge::Bridge(kotlin));
            Ok(())
        });
    builder.build()
}
