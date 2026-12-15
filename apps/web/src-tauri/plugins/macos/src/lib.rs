//! What Localix Code's app answers the system on macOS with an object of its own class: a press on
//! one of its notices, told back by the notice's key (`follow_clicks`). Elsewhere nothing.

#[cfg(target_os = "macos")]
#[allow(
    unsafe_code,
    reason = "a class of the app's own is defined only with `unsafe`"
)]
mod clicks;

#[cfg(target_os = "macos")]
pub use clicks::follow_clicks;
