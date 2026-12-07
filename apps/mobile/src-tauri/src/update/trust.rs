//! Where the app looks for its updates and the one key it trusts to sign them, both fixed when the
//! app is built by its channel (`build.rs`): a prod build reads the published manifest under the
//! release key; a dev build (`cfg(dev_channel)`) reads the Mac that serves it under the Mac's test
//! key. Never through a setting at run time, and nothing of the dev channel is in a prod build.

/// The owner's release key (`ssh-ed25519 AAAA…`), the public half of the key a release's
/// manifest is signed with. The owner sets it; until then a prod build takes no manifest and says
/// so.
#[cfg(not(dev_channel))]
const OWNER_KEY: &str = "";

/// The key a manifest must be signed with in this build.
#[cfg(not(dev_channel))]
pub const RELEASE_KEY: &str = OWNER_KEY;
/// The key a manifest must be signed with in this build: the Mac's test key.
#[cfg(dev_channel)]
pub const RELEASE_KEY: &str = env!("LOCALIX_CODE_DEV_KEY");

/// Where this build reads the manifest; its signature is beside it with `.sig` added.
#[cfg(not(dev_channel))]
pub const MANIFEST_URL: &str = "https://dl.localix.ai/localix-code/android/manifest.json";
/// Where this build reads the manifest: the Mac that serves a dev build's updates.
#[cfg(dev_channel)]
pub const MANIFEST_URL: &str = env!("LOCALIX_CODE_DEV_URL");

/// Whether this is a dev build, whose Mac serves plain `http` (what it serves is still checked by
/// the signed digests).
pub const TEST_BUILD: bool = cfg!(dev_channel);
