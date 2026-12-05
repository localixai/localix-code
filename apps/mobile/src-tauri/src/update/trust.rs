//! Where the app looks for its updates and the one key it trusts to sign them, both fixed when the
//! app is built: a build for testing gives its own through the environment of the build
//! (`LOCALIX_CODE_UPDATE_KEY`, `LOCALIX_CODE_UPDATE_URL`), never through a setting at run time.

/// The owner's release key (`ssh-ed25519 AAAA…`), the public half of the key a release's
/// manifest is signed with. The owner sets it; until then a build without
/// `LOCALIX_CODE_UPDATE_KEY` takes no manifest and says so.
const OWNER_KEY: &str = "";

/// The key a manifest must be signed with in this build.
pub const RELEASE_KEY: &str = match option_env!("LOCALIX_CODE_UPDATE_KEY") {
    Some(key) => key,
    None => OWNER_KEY,
};

/// Where a release publishes the manifest; its signature is beside it with `.sig` added.
const PUBLISHED: &str = "https://dl.localix.ai/localix-code/android/manifest.json";

/// Where this build reads the manifest.
pub const MANIFEST_URL: &str = match option_env!("LOCALIX_CODE_UPDATE_URL") {
    Some(url) => url,
    None => PUBLISHED,
};

/// Whether this build was pointed at a server of its own for testing, which may serve plain
/// `http` (what it serves is still checked by the signed digests).
pub const TEST_BUILD: bool = option_env!("LOCALIX_CODE_UPDATE_URL").is_some();
