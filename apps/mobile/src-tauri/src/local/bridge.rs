//! The app's Kotlin side, as the Rust side asks it (`LocalServerPlugin.kt`): where the app's
//! folders are, the phone's resolvers, the foreground service that keeps the servers alive (its
//! notification and its Stop), the notifications' permission, and Android's installer for the
//! app's own update (`AppInstaller.kt`). Each call blocks its thread
//! until Kotlin answers, so none is made on the main thread.

use serde::{Deserialize, Serialize};
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{Manager as _, Runtime};

/// Where the app's own folders are on this phone.
#[derive(Debug, Clone, Deserialize)]
pub struct Paths {
    /// The app's files folder (`filesDir`): the servers and the downloads.
    pub files: String,
    /// The app's cache folder (`cacheDir`): proot's own files.
    pub cache: String,
    /// The native library folder (`nativeLibraryDir`): proot and its loader.
    pub native: String,
}

#[derive(Debug, Deserialize)]
struct Resolvers {
    servers: Vec<String>,
}

/// What the foreground service shows, or that it ends.
#[derive(Debug, Serialize)]
struct Keep<'a> {
    /// The notification's text; `None` stops the service.
    text: Option<&'a str>,
}

/// The APK handed to Android's installer.
#[derive(Debug, Serialize)]
struct Apk<'a> {
    path: &'a str,
}

/// What Android's installer said: `asked` (its prompt is shown to the person), `installed`, or
/// `failed` with its message.
#[derive(Debug, Deserialize)]
pub struct Installed {
    /// Where it stands.
    pub status: String,
    /// The installer's words, when it failed.
    #[serde(default)]
    pub message: Option<String>,
}

/// The Kotlin side.
pub struct Bridge<R: Runtime>(PluginHandle<R>);

/// Why Kotlin did not answer.
pub type BridgeError = tauri::plugin::mobile::PluginInvokeError;

impl<R: Runtime> Bridge<R> {
    /// The app's folders.
    pub fn paths(&self) -> Result<Paths, BridgeError> {
        self.0.run_mobile_plugin("paths", ())
    }

    /// The resolvers of the network the phone is on now; none when it is on none.
    pub fn resolvers(&self) -> Vec<String> {
        self.0
            .run_mobile_plugin::<Resolvers>("resolvers", ())
            .map(|r| r.servers)
            .unwrap_or_default()
    }

    /// Starts or updates the foreground service with `text`, or stops it with `None`.
    pub fn keep(&self, text: Option<&str>) -> Result<(), BridgeError> {
        self.0
            .run_mobile_plugin::<serde_json::Value>("keep", Keep { text })?;
        Ok(())
    }

    /// Asks for the permission to show notifications, once, where the phone asks for it.
    pub fn ask_notifications(&self) {
        drop(
            self.0
                .run_mobile_plugin::<serde_json::Value>("notifications", ()),
        );
    }

    /// Hands the APK at `path` to Android's installer and waits until it asks the person or fails.
    pub fn install_apk(&self, path: &str) -> Result<Installed, BridgeError> {
        self.0.run_mobile_plugin("installApk", Apk { path })
    }

    /// Waits until the person presses Stop in the notification; an error when Kotlin is gone.
    pub fn stop_pressed(&self) -> Result<(), BridgeError> {
        self.0
            .run_mobile_plugin::<serde_json::Value>("waitStop", ())?;
        Ok(())
    }
}

/// The plugin that loads the Kotlin side and keeps its handle in the app's state.
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("localserver")
        .setup(|app, api| {
            let handle = api.register_android_plugin("ai.localix.code", "LocalServerPlugin")?;
            app.manage(Bridge(handle));
            Ok(())
        })
        .build()
}
