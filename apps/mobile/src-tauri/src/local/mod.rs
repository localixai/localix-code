//! Servers on this phone: an Ubuntu system run under proot inside the app's own storage, with
//! localixd and the agents the person chose in it, started on a loopback port and kept alive by a
//! foreground service, and reached by the page like any other server.
//!
//! The pure parts are built and tested on any machine: the plan of steps and the pins
//! ([`plan`], [`pins`]), what makes the agents ready ([`ready`]), what a server holds ([`held`]), the prepared system every server is copied from ([`base`], [`copy`]), the progress
//! ([`progress`]), the unpacking ([`unpack`]), the files written into the system and what is read
//! back ([`guest`]), the proot command ([`proot`]) and the records on disk ([`servers`]). What touches the phone (downloads, processes, the service, the opener's watch) is
//! built for Android alone; the page's commands are in `crate::android`.

// Off Android only the tests use the pure parts; the phone's runtime uses all of them.
#![cfg_attr(not(target_os = "android"), allow(dead_code))]

pub mod base;
pub mod copy;
pub mod fetch;
pub mod guest;
pub mod held;
pub mod pins;
pub mod plan;
pub mod progress;
pub mod proot;
pub mod ready;
pub mod screen;
pub mod servers;
pub mod trial;
pub mod unpack;

#[cfg(target_os = "android")]
pub mod agents;
#[cfg(target_os = "android")]
pub mod bridge;
#[cfg(target_os = "android")]
pub mod files;
#[cfg(target_os = "android")]
pub mod lifecycle;
#[cfg(target_os = "android")]
pub mod manager;
#[cfg(target_os = "android")]
pub mod refresh;
#[cfg(target_os = "android")]
pub mod run;
#[cfg(target_os = "android")]
pub mod serve;
#[cfg(target_os = "android")]
pub mod signin;
#[cfg(target_os = "android")]
pub mod system;
#[cfg(target_os = "android")]
pub mod watch;

#[cfg(test)]
pub(crate) mod scratch;
