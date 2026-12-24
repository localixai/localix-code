//! What a phone reads of the product's one manifest (`localix-code-update`'s, re-exported here):
//! its app, the APK under `android`. The format, its checks and its signature are the channel's
//! alone.

pub use localix_code_update::manifest::{AppRelease, Manifest, decode};

use localix_code_update::Download;

use super::trust::BY_STORE;

/// The manifest's name of the phone's app.
pub const ANDROID: &str = "android";

/// The app a manifest publishes, to an app that takes its updates there; none to a store's.
fn offered_here(app: Option<&AppRelease>, by_store: bool) -> Option<&AppRelease> {
    app.filter(|_| !by_store)
}

/// What a phone takes from a manifest.
pub trait Phone {
    /// The phone's app, when the manifest publishes one and this app takes it from there: an app
    /// of a store is the store's to update ([`BY_STORE`]).
    fn android(&self) -> Option<&AppRelease>;
    /// The APK as a download, checked like the others; none when no app is published for it.
    fn apk(&self) -> Option<Download>;
}

impl Phone for Manifest {
    fn android(&self) -> Option<&AppRelease> {
        offered_here(self.app(ANDROID), BY_STORE)
    }

    fn apk(&self) -> Option<Download> {
        self.android().map(AppRelease::download)
    }
}

#[cfg(test)]
#[path = "manifest_tests.rs"]
mod tests;
