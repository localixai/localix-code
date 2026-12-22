//! The plugin's Kotlin side, as the Rust side asks it (`PhonePlugin.kt`, `LocalServers.kt`): where
//! the app's folders are, the phone's resolvers, the foreground service that keeps the servers
//! alive (its notification and its Stop), the notifications' permission, and Android's installer
//! for the app's own update (`AppInstaller.kt`), and the keystore that seals the page's kept
//! secrets (`KeptSeal.kt`, `crate::kept`). Each call blocks its
//! thread until Kotlin answers, so none is made on the main thread. The page never reaches these:
//! the plugin's permissions name only its Rust commands (`build.rs`).

use serde::{Deserialize, Serialize};
use tauri::plugin::PluginHandle;
use tauri::{AppHandle, Manager as _, Runtime, Wry};

use super::live::Words;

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
    /// What the notification says and offers; `None` stops the service.
    now: Option<&'a Words>,
}

/// The APK handed to Android's installer.
#[derive(Debug, Serialize)]
struct Apk<'a> {
    path: &'a str,
}

/// A text handed to the keystore to seal or open (`KeptSeal.kt`), and its answer.
#[derive(Debug, Serialize, Deserialize)]
struct Text {
    text: String,
}

/// Where Android's installer stands with an update.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum InstallStatus {
    /// Its prompt is shown to the person.
    Asked,
    /// The update is installed.
    Installed,
    /// It did not take the update.
    Failed,
}

/// What Android's installer said.
#[derive(Debug, Deserialize)]
pub struct Installed {
    /// Where it stands.
    pub status: InstallStatus,
    /// The installer's words, when it failed.
    #[serde(default)]
    message: Option<String>,
}

impl Installed {
    /// Why it did not take the update.
    pub fn why(self) -> String {
        self.message
            .unwrap_or_else(|| "Android's installer did not take the update".to_owned())
    }
}

/// What Kotlin answers once a download is published to the device's Downloads folder.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SavedDownload {
    /// Final unique filename in Downloads.
    pub name: String,
    /// `content://` URI for Open / Share.
    pub uri: String,
    /// MIME type used when launching a viewer or share sheet.
    pub mime: String,
    /// Human-readable folder label (e.g. `Downloads/Localix Code`).
    pub place: String,
}

#[derive(Debug, Deserialize)]
struct DownloadId {
    id: String,
}

#[derive(Debug, Serialize)]
struct DownloadBegin<'a> {
    name: &'a str,
    mime: &'a str,
}

#[derive(Debug, Serialize)]
struct DownloadWrite<'a> {
    id: &'a str,
    data: &'a str,
}

#[derive(Debug, Serialize)]
struct DownloadRef<'a> {
    id: &'a str,
}

#[derive(Debug, Serialize)]
struct DownloadOpen<'a> {
    uri: &'a str,
    mime: &'a str,
    name: &'a str,
}

#[derive(Serialize)]
struct Listen {
    events: tauri::ipc::Channel<serde_json::Value>,
}

/// What the agents do now, as Kotlin's `WorkArgs` reads it; no title is nothing.
#[derive(Serialize)]
struct WorkShown<'a> {
    title: Option<&'a str>,
    detail: &'a str,
    done: u32,
    all: u32,
}

#[derive(Debug, Serialize)]
struct NoticeSync<'a> {
    now: &'a [crate::notices::Notice],
}

#[derive(Debug, Deserialize)]
struct NoticeSyncReply {
    #[serde(default)]
    listening: bool,
}

#[derive(Debug, Serialize)]
struct RecentsShown<'a> {
    now: &'a [crate::recents::Recent],
}

#[derive(Debug, Deserialize)]
struct SharedReply {
    items: Vec<crate::shared::Shared>,
}

/// The Kotlin side, kept in the app's state as the plugin loads (`crate::init`).
pub struct Bridge<R: Runtime>(pub(crate) PluginHandle<R>);

/// Why Kotlin did not answer.
pub type BridgeError = tauri::plugin::mobile::PluginInvokeError;

/// Asks Kotlin for `name` with `args`, which answers nothing but that it is done.
pub(crate) fn told<R: Runtime>(
    handle: &PluginHandle<R>,
    name: &str,
    args: impl Serialize,
) -> Result<(), BridgeError> {
    handle
        .run_mobile_plugin::<serde_json::Value>(name, args)
        .map(drop)
}

/// Does `work` with the Kotlin side for a command of the page's, off the async threads.
pub(crate) async fn run<T: Send + 'static>(
    app: AppHandle<Wry>,
    work: impl FnOnce(&Bridge<Wry>) -> Result<T, BridgeError> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bridge = app
            .try_state::<Bridge<Wry>>()
            .ok_or_else(|| "the phone plugin is not ready yet".to_owned())?;
        work(&bridge).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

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

    /// Starts or updates the foreground service with the words `now`, or stops it with `None`.
    pub fn keep(&self, now: Option<&Words>) -> Result<(), BridgeError> {
        told(&self.0, "keep", Keep { now })
    }

    /// Asks for the permission to show notifications, once, where the phone asks for it.
    pub fn ask_notifications(&self) {
        drop(told(&self.0, "notifications", ()));
    }

    /// Has `events` hear each press of Stop in the service's notification from now on.
    pub fn listen_stops(
        &self,
        events: tauri::ipc::Channel<serde_json::Value>,
    ) -> Result<(), BridgeError> {
        told(&self.0, "stopListen", Listen { events })
    }

    /// Waits for what came of an update the installer asked the person about: `installed`, or
    /// `failed` with why (their Cancel, Android's refusal).
    pub fn wait_install(&self) -> Result<Installed, BridgeError> {
        self.0.run_mobile_plugin("waitInstall", ())
    }

    /// `plain` sealed by the app's key in the Android Keystore (AES-GCM; the key never leaves it).
    pub fn seal(&self, plain: &str) -> Result<String, BridgeError> {
        let text = plain.to_owned();
        Ok(self
            .0
            .run_mobile_plugin::<Text>("seal", Text { text })?
            .text)
    }

    /// A text `seal` gave, opened by the same key; an error when this phone's key does not open it.
    pub fn open(&self, sealed: &str) -> Result<String, BridgeError> {
        let text = sealed.to_owned();
        Ok(self
            .0
            .run_mobile_plugin::<Text>("open", Text { text })?
            .text)
    }

    /// Hands the APK at `path` to Android's installer and waits until it asks the person or fails.
    pub fn install_apk(&self, path: &str) -> Result<Installed, BridgeError> {
        self.0.run_mobile_plugin("installApk", Apk { path })
    }

    /// Starts a streaming save into Android Downloads and returns its session id.
    pub fn download_begin(&self, name: &str, mime: &str) -> Result<String, BridgeError> {
        Ok(self
            .0
            .run_mobile_plugin::<DownloadId>("downloadBegin", DownloadBegin { name, mime })?
            .id)
    }

    /// Appends one Base64-encoded chunk to an open download session.
    pub fn download_write(&self, id: &str, data: &str) -> Result<(), BridgeError> {
        told(&self.0, "downloadWrite", DownloadWrite { id, data })
    }

    /// Finalizes a download session so it becomes visible in Files.
    pub fn download_finish(&self, id: &str) -> Result<SavedDownload, BridgeError> {
        self.0
            .run_mobile_plugin("downloadFinish", DownloadRef { id })
    }

    /// Cancels an open download session and removes its pending row or partial file.
    pub fn download_abort(&self, id: &str) -> Result<(), BridgeError> {
        told(&self.0, "downloadAbort", DownloadRef { id })
    }

    /// Opens a saved download URI with the device's viewer or installer.
    pub fn download_open(&self, uri: &str, mime: &str) -> Result<(), BridgeError> {
        told(
            &self.0,
            "downloadOpen",
            DownloadOpen {
                uri,
                mime,
                name: "",
            },
        )
    }

    /// Hands a saved download URI to Android's Share sheet.
    pub fn download_share(&self, uri: &str, mime: &str, name: &str) -> Result<(), BridgeError> {
        told(&self.0, "downloadShare", DownloadOpen { uri, mime, name })
    }

    /// Registers the channel Kotlin uses to deliver notification taps back to Rust.
    pub fn listen_notices(
        &self,
        events: tauri::ipc::Channel<serde_json::Value>,
    ) -> Result<(), BridgeError> {
        told(&self.0, "noticeListen", Listen { events })
    }

    /// Passes on what the agents do now, for the notification shown while the person is away.
    pub fn work(&self, now: Option<&crate::notices::Work>) -> Result<(), BridgeError> {
        let steps = now
            .and_then(|work| work.steps)
            .map(crate::notices::drawn)
            .unwrap_or(crate::notices::Steps { done: 0, all: 0 });
        told(
            &self.0,
            "working",
            WorkShown {
                title: now.map(|work| work.title.as_str()),
                detail: now.map_or("", |work| work.detail.as_str()),
                done: steps.done,
                all: steps.all,
            },
        )
    }

    /// Shows the last chats in the menu of the app's icon.
    pub fn show_recents(&self, now: &[crate::recents::Recent]) -> Result<(), BridgeError> {
        told(&self.0, "recents", RecentsShown { now })
    }

    /// Takes what other apps shared into this one, their files read whole.
    pub fn take_shared(&self) -> Result<Vec<crate::shared::Shared>, BridgeError> {
        Ok(self
            .0
            .run_mobile_plugin::<SharedReply>("takeShared", ())?
            .items)
    }

    /// Syncs the page's waiting notices with Android's native notification manager and reports
    /// whether Kotlin currently has a tap channel attached.
    pub fn sync_notices(&self, now: &[crate::notices::Notice]) -> Result<bool, BridgeError> {
        Ok(self
            .0
            .run_mobile_plugin::<NoticeSyncReply>("notices", NoticeSync { now })?
            .listening)
    }
}
