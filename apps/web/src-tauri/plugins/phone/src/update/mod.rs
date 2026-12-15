//! The app's updates on a phone: its own APK, and what the servers on the phone hold (localixd,
//! the system's packages and Node.js, the agents), all from the product's one manifest, which a
//! release publishes and signs with the release key ([`trust`]).
//!
//! The format, the signature, versions and the trust are the one update channel's
//! (`localix-code-update`, shared with the Mac's app): [`manifest`] adds what a phone reads of it
//! (its APK and its servers' pins). The pure parts are built and tested on any machine: what
//! each server is offered, the steps that bring it in and when ([`offer`]), and what is kept
//! between runs ([`store`], [`record`]); the state the page reads is the channel's ([`status`]). What touches the phone is built for Android alone: the look
//! for the manifest and the app's own APK handed to Android's installer ([`updater`], [`apk`]),
//! the servers' updates ([`servers`]) and the page's commands ([`commands`]). The steps that change
//! a server are the server's own (`crate::local::refresh`), taken by the one runner every install
//! uses.
//!
//! The app looks when it starts and each time it comes back to the front, at most once every six
//! hours, and when the person asks; nothing looks on a timer.

// Off Android only the tests use the pure parts; the phone's runtime uses all of them.
#![cfg_attr(not(target_os = "android"), allow(dead_code))]

pub mod manifest;
pub mod offer;
pub mod record;
pub mod store;

pub use localix_code_update::{status, trust, version};

#[cfg(target_os = "android")]
pub mod apk;
#[cfg(target_os = "android")]
pub(crate) mod commands;
#[cfg(target_os = "android")]
pub mod servers;
#[cfg(target_os = "android")]
pub mod updater;
