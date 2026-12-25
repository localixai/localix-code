//! The plugin's Kotlin side, as the Rust side asks it (`ServersPlugin.kt`): where the app's folders
//! are, where in the APK a thing it carries lies, the phone's resolvers, the foreground service that
//! keeps the servers alive (its notification and its Stop). Each
//! call blocks its thread until Kotlin answers, so none is made on the main thread. The page never
//! reaches these: the plugin's permissions name only its Rust commands (`build.rs`).

use serde::{Deserialize, Serialize};
use tauri::Runtime;
use tauri::ipc::Channel;
use tauri::plugin::PluginHandle;
use tauri::plugin::mobile::PluginInvokeError;

use super::live::Words;

/// Where the app's own folders are on this phone.
#[derive(Debug, Clone, Deserialize)]
pub struct Paths {
    /// The app's files folder (`filesDir`): the servers.
    pub files: String,
    /// The app's cache folder (`cacheDir`): proot's own files, and a download until it is unpacked.
    pub cache: String,
    /// The native library folder (`nativeLibraryDir`): proot and its loader.
    pub native: String,
}

/// Where one of the app's assets lies, in a build that carries it, uncompressed, inside a file.
#[derive(Debug, Clone, Deserialize)]
pub struct Asset {
    /// The APK.
    pub path: String,
    /// Its first byte there.
    pub offset: u64,
    /// How many bytes it is.
    pub length: u64,
}

#[derive(Debug, Serialize)]
struct Named<'a> {
    name: &'a str,
}

#[derive(Debug, Deserialize)]
struct Resolvers {
    servers: Vec<String>,
}

/// What the foreground service shows; none ends it.
#[derive(Debug, Serialize)]
struct Keep<'a> {
    now: Option<&'a Words>,
}

#[derive(Serialize)]
struct Listen {
    events: Channel<serde_json::Value>,
}

/// The Kotlin side, kept in the app's state as the plugin loads.
pub struct Bridge<R: Runtime>(pub(crate) PluginHandle<R>);

impl<R: Runtime> Bridge<R> {
    /// Asks Kotlin for `name` with `args`, which answers nothing but that it is done.
    fn told(&self, name: &str, args: impl Serialize) -> Result<(), PluginInvokeError> {
        self.0
            .run_mobile_plugin::<serde_json::Value>(name, args)
            .map(drop)
    }

    /// The app's folders.
    pub fn paths(&self) -> Result<Paths, PluginInvokeError> {
        self.0.run_mobile_plugin("paths", ())
    }

    /// Where the asset `name` lies in the APK.
    pub fn asset(&self, name: &str) -> Result<Asset, PluginInvokeError> {
        self.0.run_mobile_plugin("asset", Named { name })
    }

    /// The resolvers of the network the phone is on now; none when it is on none.
    pub fn resolvers(&self) -> Vec<String> {
        self.0
            .run_mobile_plugin::<Resolvers>("resolvers", ())
            .map(|r| r.servers)
            .unwrap_or_default()
    }

    /// Starts or updates the foreground service with the words `now`, or stops it with `None`.
    pub fn keep(&self, now: Option<&Words>) -> Result<(), PluginInvokeError> {
        self.told("keep", Keep { now })
    }

    /// Has `events` hear each press of Stop in the service's notification from now on.
    pub fn listen_stops(
        &self,
        events: Channel<serde_json::Value>,
    ) -> Result<(), PluginInvokeError> {
        self.told("stopListen", Listen { events })
    }
}
