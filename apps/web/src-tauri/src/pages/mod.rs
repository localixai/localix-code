//! The in-app browser's parts that no system owns (TERM-136): web pages inside the window, as the
//! ui asks them of a platform (`packages/ui/src/web/web-pages.ts`, `WebPages`; `apps/web/src/host/
//! platform/tauri-pages.ts` on the page's side). Each system lays a native web view of its own over
//! the page's slot (the Mac's `platform/macos/pages`, Android's `platform/android/pages`); what the
//! ui asks (`asks.rs`), what a page may load (`policy.rs`), where it stands (`geometry.rs`,
//! `laid.rs`), the load it shows (`epoch.rs`), its state (`state.rs`, `seen.rs`), find and pick
//! (`scripts.rs`, the page scripts in `scripts/`, the pick's answer `evidence.rs`) and the one
//! event its window hears (`told.rs`) are written once, here, and pure. Android's own reading of
//! what its view says (`heard.rs`, `watch.rs`) is built for Android and for the tests, so the Mac's
//! build carries none of it, and what an act of the agent's waits for (`requests.rs`) for the Mac,
//! the one system with the agent's hands.

pub(crate) mod asks;
pub(crate) mod epoch;
pub(crate) mod evidence;
pub(crate) mod geometry;
#[cfg(any(target_os = "android", test))]
pub(crate) mod heard;
#[cfg(any(target_os = "android", test))]
pub(crate) mod laid;
pub(crate) mod policy;
#[cfg(any(target_os = "macos", test))]
pub(crate) mod requests;
pub(crate) mod scripts;
pub(crate) mod seen;
pub(crate) mod state;
pub(crate) mod told;
#[cfg(any(target_os = "android", test))]
pub(crate) mod watch;
