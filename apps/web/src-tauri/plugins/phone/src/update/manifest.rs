//! What a phone reads of the product's one manifest (`localix-code-update`'s, re-exported here):
//! its app, the APK under `android`, and the pins its servers' system is made from. The format,
//! its checks and its signature are the channel's alone.

pub use localix_code_update::manifest::{AppRelease, FORMAT, Manifest, Pinned, Revision, decode};

use crate::local::pins::{Download, Pins};

/// The manifest's name of the phone's app.
pub const ANDROID: &str = "android";

/// What a phone takes from a manifest.
pub trait Phone {
    /// The phone's app, when the manifest publishes one.
    fn android(&self) -> Option<&AppRelease>;
    /// The APK as a download, checked like the others; none when no app is published for it.
    fn apk(&self) -> Option<Download>;
    /// The pins it offers for a server's system.
    fn pins(&self) -> Pins;
}

impl Phone for Manifest {
    fn android(&self) -> Option<&AppRelease> {
        self.app(ANDROID)
    }

    fn apk(&self) -> Option<Download> {
        self.android().map(AppRelease::download)
    }

    fn pins(&self) -> Pins {
        Pins {
            ubuntu: self.ubuntu.download.clone(),
            node: self.node.download.clone(),
            localixd: self.localixd.download.clone(),
            system: self.system.version.clone().into(),
        }
    }
}

#[cfg(test)]
#[path = "manifest_tests.rs"]
pub(crate) mod tests;
