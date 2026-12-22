//! The pinned downloads a server's system is made from: Ubuntu's base system, Node.js and
//! localixd, each with its version, where it is published, its SHA-256 and its size, and the
//! revision of the system's own packages. The app carries its own ([`BUILTIN`], also written as
//! `pins.json` beside the crate, which a release's manifest is made from); a verified update
//! manifest may carry newer ones, which the whole process takes from then on ([`adopt`]), layer by
//! layer and never older than the app's own.

use std::borrow::Cow;
use std::sync::{Arc, RwLock};

use serde::{Deserialize, Serialize};

use crate::update::version::newer;

/// A file a server needs, downloaded once into the app's cache and checked by its digest: the
/// update channel's one kind of download.
pub use localix_code_update::Download;

/// Everything a prepared system is made from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pins {
    /// Ubuntu 24.04 LTS's base system for arm64.
    pub ubuntu: Download,
    /// Node.js for Linux on arm64: npm installs the agents.
    pub node: Download,
    /// localixd's static Linux build for arm64.
    pub localixd: Download,
    /// The revision of the system's own packages: a higher one has servers upgrade them.
    pub system: Cow<'static, str>,
}

/// The pins this build of the app carries.
pub const BUILTIN: Pins = Pins {
    ubuntu: Download {
        version: Cow::Borrowed("24.04.5"),
        url: Cow::Borrowed(
            "https://cdimage.ubuntu.com/ubuntu-base/releases/24.04.5/release/ubuntu-base-24.04.5-base-arm64.tar.gz",
        ),
        sha256: Cow::Borrowed("a91d5a93010193712d346d761372b7c9db6dfcf093893161c64ca107f05914f2"),
        size: 29_936_675,
    },
    node: Download {
        version: Cow::Borrowed("26.14.0"),
        url: Cow::Borrowed("https://nodejs.org/dist/v26.14.0/node-v26.14.0-linux-arm64.tar.gz"),
        sha256: Cow::Borrowed("206121672327663b8b41d73a3a72bd412f4e5d336aad55cbdb3abe4af06787c7"),
        size: 63_136_600,
    },
    localixd: Download {
        version: Cow::Borrowed("0.15.0"),
        url: Cow::Borrowed("https://dl.localix.ai/localixd/0.15.0/localixd-0.15.0-linux-arm64.gz"),
        sha256: Cow::Borrowed("34d4324e248531790c65589d34a5111b4b7ab83b0fa1e52a5799a64d62be2130"),
        size: 9_993_273,
    },
    system: Cow::Borrowed("2"),
};

/// The pins the process takes now; none until a manifest's were adopted.
static CURRENT: RwLock<Option<Arc<Pins>>> = RwLock::new(None);

/// The pins the process takes now.
pub fn current() -> Arc<Pins> {
    CURRENT
        .read()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .clone()
        .unwrap_or_else(|| Arc::new(BUILTIN))
}

/// Takes `offered` from now on, each layer only where it is newer than the app's own.
pub fn adopt(offered: &Pins) {
    let taken = newest(&BUILTIN, offered);
    *CURRENT
        .write()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(Arc::new(taken));
}

/// Layer by layer, the newer of `own` and `offered`; the same version keeps `own`'s.
pub fn newest(own: &Pins, offered: &Pins) -> Pins {
    let pick = |own: &Download, offered: &Download| {
        if newer(&offered.version, &own.version) {
            offered.clone()
        } else {
            own.clone()
        }
    };
    Pins {
        ubuntu: pick(&own.ubuntu, &offered.ubuntu),
        node: pick(&own.node, &offered.node),
        localixd: pick(&own.localixd, &offered.localixd),
        system: if newer(&offered.system, &own.system) {
            offered.system.clone()
        } else {
            own.system.clone()
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with_localixd(version: &'static str) -> Pins {
        let mut pins = BUILTIN;
        pins.localixd.version = Cow::Borrowed(version);
        pins.localixd.url = Cow::Owned(format!("https://dl.localix.ai/localixd/{version}/x.gz"));
        pins
    }

    #[test]
    fn the_release_pins_file_is_the_apps_own() {
        let file = include_str!("../../pins.json");
        let read: Result<Pins, _> = serde_json::from_str(file);
        assert_eq!(
            read.ok(),
            Some(BUILTIN),
            "pins.json and BUILTIN must say the same"
        );
    }

    #[test]
    fn the_builtin_pins_are_whole_digests_over_https() {
        for download in [&BUILTIN.ubuntu, &BUILTIN.node, &BUILTIN.localixd] {
            assert_eq!(download.fault(false), None);
        }
        assert_eq!(BUILTIN.localixd.file(), "localixd-0.15.0-linux-arm64.gz");
    }

    #[test]
    fn a_download_that_is_not_whole_is_refused() {
        let mut bad = BUILTIN.localixd.clone();
        bad.url = Cow::Borrowed("http://dl.localix.ai/localixd/x.gz");
        assert!(bad.fault(false).is_some());
        assert_eq!(bad.fault(true), None, "a test build may serve plain http");
        let mut bad = BUILTIN.localixd.clone();
        bad.sha256 = Cow::Borrowed("abc");
        assert!(bad.fault(false).is_some());
        let mut bad = BUILTIN.localixd.clone();
        bad.url = Cow::Borrowed("https://dl.localix.ai/");
        assert!(bad.fault(false).is_some());
    }

    #[test]
    fn only_newer_layers_are_taken() {
        let taken = newest(&BUILTIN, &with_localixd("0.15.0"));
        assert_eq!(taken.localixd.version, "0.15.0");
        assert_eq!(taken.node, BUILTIN.node);
        let kept = newest(&BUILTIN, &with_localixd("0.5.0"));
        assert_eq!(
            kept.localixd, BUILTIN.localixd,
            "never older than the app's own"
        );
        let mut system = BUILTIN;
        system.system = Cow::Borrowed("2");
        assert_eq!(newest(&BUILTIN, &system).system, "2");
    }
}
