//! The app's own update on a phone: its APK, from the product's one manifest, which a release
//! publishes and signs with the release key ([`trust`]). An app of a store takes none here: the
//! store updates it (`trust::BY_STORE`).
//!
//! The format, the signature, versions and the trust are the one update channel's
//! (`localix-code-update`, shared with the Mac's app): [`manifest`] adds what a phone reads of it.
//! The pure parts are built and tested on any machine: the manifest, what is kept between runs
//! ([`store`], [`record`]) and a download kept only whole ([`fetch`]); the state the page reads is
//! the channel's ([`status`]). What touches the phone is built for Android alone: the look for the
//! manifest and the APK handed to Android's installer ([`updater`], [`apk`]) and the page's commands
//! ([`commands`]).
//!
//! The app looks when it starts and each time it comes back to the front, at most once every six
//! hours, and when the person asks; nothing looks on a timer.

// Off Android only the tests use the pure parts; the phone's runtime uses all of them.
#![cfg_attr(not(target_os = "android"), allow(dead_code))]

pub mod fetch;
pub mod manifest;
pub mod record;
pub mod store;

pub use localix_code_update::{status, trust};

#[cfg(target_os = "android")]
pub mod apk;
#[cfg(target_os = "android")]
pub(crate) mod commands;
#[cfg(target_os = "android")]
pub mod updater;
