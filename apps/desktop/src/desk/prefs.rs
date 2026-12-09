//! The app's settings that localixd keeps (`browser/settings_daemon.rs` holds them), carried
//! over the one connection the app keeps to localixd (`term/daemon.rs`): read on a thread of
//! their own as the app opens, heard after every change of any client's and read again as the
//! connection is made anew, and the person's change in Settings set there. Settings is drawn
//! again with each answer, and with localixd's words where it refused a change.

use std::sync::Arc;

use serde_json::Value;

use super::Desk;
use crate::browser::DaemonSettings;
use crate::terminal::daemon::{Client, Prefs};

/// What draws Settings again once localixd has answered: with its words where it refused.
pub(super) type Shown = Arc<dyn Fn(Option<&str>) + Send + Sync>;

impl Desk {
    /// The settings localixd keeps, read as the app opens, on a thread of its own: the
    /// localixd the chats use, started when its `serve` does not answer but never installed for
    /// this; with none here, nothing is known of them (a test build: localixd keeps none).
    pub fn hear_settings(&self) {
        let held = crate::browser::daemon_settings_held();
        if cfg!(feature = "test-server") {
            return held.told(&Prefs::new());
        }
        let shown = self.shown();
        let read = std::thread::Builder::new()
            .name("localixd-settings".into())
            .spawn(move || {
                let path = crate::browser::fresh_commands_path();
                let here = crate::update::localixd().look(path.as_deref()).is_some();
                match super::term::daemon_client().filter(|_| here) {
                    Some(client) => heard(client, held, &shown),
                    None => {
                        log::warn!("localixd's settings: no localixd here, nothing known of them");
                        held.unreached();
                    }
                }
            });
        if let Err(why) = read {
            log::warn!("localixd's settings were not read (no thread: {why})");
            held.unreached();
        }
    }

    /// The person changed a setting localixd keeps (Settings): `key` given `value` there, on a
    /// thread of its own, since localixd may take a moment to answer.
    pub(super) fn setting_asked(&self, key: &str, value: &Value) {
        let (key, value, shown) = (key.to_owned(), value.clone(), self.shown());
        let asked = std::thread::Builder::new()
            .name("localixd-setting".into())
            .spawn(move || {
                let held = crate::browser::daemon_settings_held();
                set(super::term::daemon_client(), held, &key, &value, &shown);
            });
        if let Err(why) = asked {
            (self.shown())(Some(&format!(
                "the setting was not sent to localixd: {why}"
            )));
        }
    }

    /// Settings drawn again, where there is a window.
    fn shown(&self) -> Shown {
        let browser = self.browser.clone();
        Arc::new(move |error: Option<&str>| {
            if let Some(browser) = &browser {
                browser.settings_said(error);
            }
        })
    }
}

/// `client`'s settings read into `held`, and every change localixd tells from now on: Settings
/// drawn again after each. Not reached, nothing is known of them.
pub(super) fn heard(client: &Client, held: &'static DaemonSettings, shown: &Shown) {
    let hearing = Arc::clone(shown);
    let hearer = Arc::new(move |prefs: &Prefs| {
        held.told(prefs);
        hearing(None);
    });
    match client.hear_prefs(hearer) {
        Ok(prefs) => {
            held.told(&prefs);
            shown(None);
        }
        Err(why) => {
            log::warn!("localixd's settings were not read: {why}");
            held.unreached();
        }
    }
}

/// `key` given `value` in localixd through `client`: every setting after it held and Settings
/// drawn again, or drawn with why not, what was held left as it was.
pub(super) fn set(
    client: Option<&Client>,
    held: &DaemonSettings,
    key: &str,
    value: &Value,
    shown: &Shown,
) {
    let client = client.ok_or_else(|| "localixd is not known here".to_owned());
    match client.and_then(|client| client.set_pref(key, value.clone())) {
        Ok(prefs) => {
            held.told(&prefs);
            shown(None);
        }
        Err(why) => {
            log::warn!("localixd did not keep {key}: {why}");
            shown(Some(&why));
        }
    }
}

#[cfg(test)]
#[path = "prefs_tests.rs"]
mod tests;
