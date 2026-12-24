//! Where the app looks for its updates and the one key it trusts to sign them, both fixed when the
//! app is built by its channel (`build.rs`): a prod build reads the published manifest under the
//! release key; a dev build (`cfg(dev_channel)`) reads the Mac that serves it under the Mac's test
//! key (`scripts/dev-updates.mjs`). Never through a setting at run time, and nothing of the dev
//! channel is in a prod build. One for every system: the phone and the Mac read the same manifest.

/// The release key's public half (an OpenSSH `ssh-ed25519` line) a prod build's manifest is signed
/// with: the key localixd's releases are signed by (its `install.sh`, the Mac's keeper), used here
/// under the manifest's own namespace (`localix-code-update`), so a signature of one never passes
/// for the other. The app's release refuses to sign with a key whose public half is not this.
#[cfg(not(dev_channel))]
pub const RELEASE_KEY: &str =
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIK5CuI8tXq/x7kk80Jfo+zFAY5yprwcOv1uasCxYLHkt";
/// The key a dev build's manifest is signed with: the Mac's test key.
#[cfg(dev_channel)]
pub const RELEASE_KEY: &str = env!("LOCALIX_CODE_DEV_KEY");

/// Where a prod build reads the manifest, one for every system (its `apps` map names each one's
/// build); its signature is beside it with `.sig` added. Not the old phone app's Android path: the
/// two channels stay apart until this app takes the old one's place.
#[cfg(not(dev_channel))]
pub const MANIFEST_URL: &str = "https://dl.localix.ai/localix-code/app/manifest.json";
/// Where a dev build reads the manifest: the Mac that serves its updates.
#[cfg(dev_channel)]
pub const MANIFEST_URL: &str = env!("LOCALIX_CODE_DEV_URL");

/// Whether this is a dev build, whose Mac serves plain `http` (what it serves is still checked by
/// the signed digests) and whose apps are signed by no one.
pub const TEST_BUILD: bool = cfg!(dev_channel);

/// Whether a store installs and updates this app (`LOCALIX_CODE_CHANNEL=play`), so the app never
/// offers itself a build of its own: Google Play forbids any other way to update an app it gave.
pub const BY_STORE: bool = cfg!(play_channel);

/// Whether this build has a release key to check updates with: without one it takes none.
pub fn signed() -> bool {
    !RELEASE_KEY.trim().is_empty()
}
