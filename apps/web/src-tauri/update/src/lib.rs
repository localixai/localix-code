//! Localix Code's one update channel (TERM-120): what every system's app takes its updates by,
//! so the format and the trust have one owner. A release publishes one manifest ([`manifest`])
//! with the app for each platform, signed with the release key
//! ([`sshsig`]); a build reads it from the one address its channel fixes ([`trust`]), compares
//! versions ([`version`]), takes each download only whole ([`download`]) and tells the page where
//! its update stands in one shape ([`status`]). How a build is installed is each
//! system's own: Android hands an APK to its installer (the phone plugin), macOS replaces its
//! bundle and starts again (the shell's `platform/macos/update`).
//!
//! What a phone downloads, the app itself and the parts of a server on it alike, comes by one
//! mechanism (the feature `fetch`): `fetch` takes a file up where it stopped and holds it to its size
//! and digest, `patient` waits for the network and goes on.
//!
//! The app looks when it starts, when it comes back to the front at most every [`EVERY`]
//! ([`due`]), and when the person asks; nothing looks on a timer.

pub mod download;
#[cfg(feature = "fetch")]
pub mod fetch;
pub mod manifest;
#[cfg(feature = "fetch")]
pub mod patient;
#[cfg(all(test, feature = "fetch"))]
mod served;
pub mod sshsig;
pub mod status;
#[cfg(any(test, feature = "signing"))]
pub mod testing;
pub mod trust;
pub mod version;

pub use download::Download;

/// The least time between two looks for the manifest that the app makes on its own, in seconds.
pub const EVERY: u64 = 6 * 60 * 60;

/// Whether the app looks for the manifest on its own now, `last` being when it last did (in
/// seconds since the epoch): never before, or [`EVERY`] since, or the clock was set back.
pub fn due(last: Option<u64>, now: u64) -> bool {
    last.is_none_or(|last| now < last || now - last >= EVERY)
}

/// The manifest's name of the platform a build for `os` on `arch` (Rust's names) is: `android`
/// for the phone's one APK, `darwin-aarch64` for an Apple silicon Mac, and `<os>-<arch>` for the
/// systems to come (`windows-x86_64`, `linux-x86_64`); none for iOS, whose store updates it.
pub fn platform(os: &str, arch: &str) -> Option<String> {
    match os {
        "android" => Some("android".to_owned()),
        "ios" => None,
        "macos" => Some(format!("darwin-{arch}")),
        _ => Some(format!("{os}-{arch}")),
    }
}

/// The manifest's name of the platform this build is.
pub fn this_platform() -> Option<String> {
    platform(std::env::consts::OS, std::env::consts::ARCH)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_system_has_its_name_in_the_manifest() {
        assert_eq!(platform("android", "aarch64").as_deref(), Some("android"));
        assert_eq!(
            platform("android", "x86_64").as_deref(),
            Some("android"),
            "one APK"
        );
        assert_eq!(
            platform("macos", "aarch64").as_deref(),
            Some("darwin-aarch64")
        );
        assert_eq!(
            platform("windows", "x86_64").as_deref(),
            Some("windows-x86_64")
        );
        assert_eq!(platform("ios", "aarch64"), None);
    }

    #[test]
    fn the_manifest_is_looked_for_at_most_every_six_hours() {
        assert!(due(None, 1_000));
        assert!(!due(Some(1_000), 1_000 + EVERY - 1));
        assert!(due(Some(1_000), 1_000 + EVERY));
        assert!(due(Some(5_000), 1_000), "a clock set back looks again");
    }
}
