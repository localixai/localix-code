//! The pages' native side on Android (TERM-136; `PagesPlugin.kt`, `PageView.kt`), as the shell
//! asks it (`src/platform/android/pages`): each page a `WebView` of its own laid over the page's
//! slot above the app's, with what it says sent back on the one channel the shell listens on. The
//! shell holds what a page shows and decides what it may load and where it stands; this side only
//! carries the calls. Each call blocks its thread until Kotlin answers on the main thread, so the
//! shell makes them from a thread of its own. The page never reaches these: no command of the
//! plugin's names them.

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tauri::Runtime;
use tauri::ipc::Channel;
use tauri::plugin::PluginHandle;

use crate::local::bridge::BridgeError;

/// The Kotlin side of the pages, kept in the app's state as their plugin loads (`crate::init_pages`).
pub struct Pages<R: Runtime>(pub(crate) PluginHandle<R>);

#[derive(Serialize)]
struct Listen {
    events: Channel<serde_json::Value>,
}

#[derive(Serialize)]
struct Open<'a> {
    id: &'a str,
    url: Option<&'a str>,
    schemes: &'a [&'a str],
}

#[derive(Serialize)]
struct Id<'a> {
    id: &'a str,
}

#[derive(Serialize)]
struct Load<'a> {
    id: &'a str,
    url: &'a str,
}

#[derive(Serialize)]
struct Go<'a> {
    id: &'a str,
    step: &'a str,
}

#[derive(Serialize)]
struct Run<'a> {
    id: &'a str,
    script: &'a str,
    /// Whether the script starts a pick: the view hears a pick's post only after one did.
    pick: bool,
}

#[derive(Serialize)]
struct Show<'a, T: Serialize> {
    id: &'a str,
    shown: Option<&'a T>,
}

/// What a page opened with: whether its scripts can answer (the pick's way back).
#[derive(Debug, Deserialize)]
pub struct Opened {
    /// Whether this phone's web view has the listener the pick posts to.
    pub messages: bool,
}

#[derive(Deserialize)]
struct Ran {
    value: Option<String>,
}

impl<R: Runtime> Pages<R> {
    /// Every page's word from now on goes to `events`, each naming its page.
    pub fn listen(&self, events: Channel<serde_json::Value>) -> Result<(), BridgeError> {
        self.0
            .run_mobile_plugin::<serde_json::Value>("pageListen", Listen { events })?;
        Ok(())
    }

    /// Makes page `id`, which may load only `schemes`, and loads `url` when there is one.
    pub fn open(
        &self,
        id: &str,
        url: Option<&str>,
        schemes: &[&str],
    ) -> Result<Opened, BridgeError> {
        self.0
            .run_mobile_plugin("pageOpen", Open { id, url, schemes })
    }

    /// Where the app's web view stands now, as the shell reads it (`T`).
    pub fn screen<T: DeserializeOwned>(&self) -> Result<T, BridgeError> {
        self.0.run_mobile_plugin("pageScreen", ())
    }

    /// Lays page `id` as `shown` says, or hides it with none.
    pub fn show<T: Serialize>(&self, id: &str, shown: Option<&T>) -> Result<(), BridgeError> {
        self.0
            .run_mobile_plugin::<serde_json::Value>("pageShow", Show { id, shown })?;
        Ok(())
    }

    /// Loads `url` in page `id`.
    pub fn load(&self, id: &str, url: &str) -> Result<(), BridgeError> {
        self.0
            .run_mobile_plugin::<serde_json::Value>("pageLoad", Load { id, url })?;
        Ok(())
    }

    /// Back, Forward, Reload or Stop (`step`) in page `id`.
    pub fn go(&self, id: &str, step: &str) -> Result<(), BridgeError> {
        self.0
            .run_mobile_plugin::<serde_json::Value>("pageGo", Go { id, step })?;
        Ok(())
    }

    /// Runs `script` in page `id`: its value as the web view answers it (JSON), none when it
    /// had none.
    pub fn run(&self, id: &str, script: &str) -> Result<Option<String>, BridgeError> {
        self.ran(Run {
            id,
            script,
            pick: false,
        })
    }

    /// Runs the pick's `script` in page `id`, its value as `run` answers it: the view hears a
    /// pick's post from now until one comes or the page goes on.
    pub fn pick(&self, id: &str, script: &str) -> Result<Option<String>, BridgeError> {
        self.ran(Run {
            id,
            script,
            pick: true,
        })
    }

    fn ran(&self, run: Run<'_>) -> Result<Option<String>, BridgeError> {
        Ok(self.0.run_mobile_plugin::<Ran>("pageRun", run)?.value)
    }

    /// Ends page `id`: its view goes.
    pub fn close(&self, id: &str) -> Result<(), BridgeError> {
        self.0
            .run_mobile_plugin::<serde_json::Value>("pageClose", Id { id })?;
        Ok(())
    }
}
