//! The app's two settings that localixd keeps rather than `settings.json`: whether agents go on
//! in their terminals as the app opens (`desktop.resume-agents`) and when a command that finished
//! out of sight is told (`desktop.command-notice`). localixd keeps every client's settings as
//! one map of keys to JSON and never reads a value (`_ai.localix/prefs/*`): the app owns these
//! two keys, their values the words its Settings page uses, read at this edge into their types,
//! the default where a value is missing or not one this app knows. Beside them it reads one page
//! flag, the welcome's mark (`page.welcome-seen.desktop`): the same `page.` keys every client's
//! pages keep their own preferences under, each product its own welcome.
//!
//! They are held here in memory, the one place the app reads them from: told as the app reaches
//! localixd (and again whenever it reaches it anew), and in place of what was held whenever
//! localixd tells of a change, another client's or the person's own (`desk/prefs.rs` carries
//! them). Until localixd has answered nothing is known: a terminal's agent is never resumed on
//! a guess (`resumes`), so one who chose Never is not resumed because localixd was late or away.

use std::collections::BTreeMap;
use std::sync::{Condvar, Mutex, OnceLock, PoisonError};
use std::time::Duration;

use serde::de::DeserializeOwned;
use serde_json::Value;

use super::CommandNotice;
use crate::browser::agents::Resuming;

/// The key of whether agents go on in their terminals as the app opens.
pub(crate) const RESUME_KEY: &str = "desktop.resume-agents";
/// The key of when a command that finished out of sight is told.
pub(crate) const NOTICE_KEY: &str = "desktop.command-notice";
/// The mark that the window's welcome was seen (welcome.rs): a page flag, `true` or absent.
pub(crate) const WELCOME_KEY: &str = "page.welcome-seen.desktop";
/// The Settings page's name of each row, beside its key in localixd.
const ROWS: [(&str, &str); 2] = [
    ("resume_agents", RESUME_KEY),
    ("command_notice", NOTICE_KEY),
];

/// Every setting localixd keeps, by key, each value as a client gave it.
pub(crate) type Prefs = BTreeMap<String, Value>;

/// The two settings, read.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(in crate::browser) struct Kept {
    pub(in crate::browser) resume_agents: Resuming,
    pub(in crate::browser) command_notice: CommandNotice,
    /// The welcome was seen, in this app or by its mark set anew from another of its windows.
    pub(in crate::browser) welcome_seen: bool,
}

/// `prefs`' value under `key` as a `T`; the default where there is none or it is not one.
fn read<T: DeserializeOwned + Default>(prefs: &Prefs, key: &str) -> T {
    (prefs.get(key))
        .and_then(|value| serde_json::from_value(value.clone()).ok())
        .unwrap_or_default()
}

impl Kept {
    /// The two settings in `prefs`, every setting localixd keeps.
    pub(in crate::browser) fn of(prefs: &Prefs) -> Self {
        Self {
            resume_agents: read(prefs, RESUME_KEY),
            command_notice: read(prefs, NOTICE_KEY),
            welcome_seen: read(prefs, WELCOME_KEY),
        }
    }

    /// The Settings page's data (`settings.rs` `page`) given these two rows: each as held, and
    /// as it is by default, for its reset.
    pub(in crate::browser) fn shown_in(self, page: &mut Value) {
        let words = |kept: Self| {
            [
                serde_json::to_value(kept.resume_agents),
                serde_json::to_value(kept.command_notice),
            ]
        };
        for (at, of) in [("settings", self), ("defaults", Self::default())] {
            for ((row, _), word) in ROWS.iter().zip(words(of)) {
                page[at][*row] = word.unwrap_or_default();
            }
        }
    }
}

/// What is known of the two settings.
#[derive(Debug, Clone, Copy)]
enum Known {
    /// localixd has not answered yet.
    Unread,
    Read(Kept),
    /// localixd could not be reached, and never was this run.
    Unreached,
}

/// The two settings as the app holds them, and a wait for localixd's first answer.
pub(crate) struct DaemonSettings {
    known: Mutex<Known>,
    answered: Condvar,
}

impl Default for DaemonSettings {
    fn default() -> Self {
        Self {
            known: Mutex::new(Known::Unread),
            answered: Condvar::new(),
        }
    }
}

impl DaemonSettings {
    /// localixd told every setting it keeps, at the first read or after a change.
    pub(crate) fn told(&self, prefs: &Prefs) {
        *crate::lock(&self.known) = Known::Read(Kept::of(prefs));
        self.answered.notify_all();
    }

    /// localixd could not be reached: what was read before stays, and with nothing read the
    /// first answer is no longer waited for.
    pub(crate) fn unreached(&self) {
        let mut known = crate::lock(&self.known);
        if matches!(*known, Known::Unread) {
            *known = Known::Unreached;
        }
        drop(known);
        self.answered.notify_all();
    }

    /// The two settings now; the defaults while localixd has told none.
    pub(in crate::browser) fn now(&self) -> Kept {
        let known = *crate::lock(&self.known);
        match known {
            Known::Read(kept) => kept,
            Known::Unread | Known::Unreached => Kept::default(),
        }
    }

    /// What localixd told, once it has; none before its first answer or where it was not reached.
    pub(in crate::browser) fn known(&self) -> Option<Kept> {
        let known = *crate::lock(&self.known);
        match known {
            Known::Read(kept) => Some(kept),
            Known::Unread | Known::Unreached => None,
        }
    }

    /// Whether agents go on in their terminals, localixd's first answer waited for `within` at
    /// most; none while it is not known (localixd not reached, or not yet).
    #[must_use]
    pub(crate) fn resumes(&self, within: Duration) -> Option<bool> {
        let known = crate::lock(&self.known);
        let (known, _) = (self.answered)
            .wait_timeout_while(known, within, |known| matches!(known, Known::Unread))
            .unwrap_or_else(PoisonError::into_inner);
        match *known {
            Known::Read(kept) => Some(kept.resume_agents == Resuming::On),
            Known::Unread | Known::Unreached => None,
        }
    }
}

/// The app's one holder of the two settings.
pub(crate) fn held() -> &'static DaemonSettings {
    static HELD: OnceLock<DaemonSettings> = OnceLock::new();
    HELD.get_or_init(DaemonSettings::default)
}

/// `value` held to the choices of `T`: what was wrong with it.
fn chosen<T: DeserializeOwned>(value: &Value) -> Result<(), String> {
    serde_json::from_value::<T>(value.clone())
        .map(drop)
        .map_err(|why| why.to_string())
}

/// The person's change on the Settings page (`{"resume_agents": "off"}`) as each of localixd's
/// keys it names, with its value; none for a change of the page's other rows. A value that is
/// not one of the row's choices is refused here and never reaches localixd.
pub(in crate::browser) fn asked(change: &Value) -> Result<Vec<(&'static str, Value)>, String> {
    let mut asked = vec![];
    for (row, key) in ROWS {
        let Some(value) = change.get(row) else {
            continue;
        };
        match key {
            RESUME_KEY => chosen::<Resuming>(value)?,
            _ => chosen::<CommandNotice>(value)?,
        }
        asked.push((key, value.clone()));
    }
    Ok(asked)
}

#[cfg(test)]
#[path = "settings_daemon_tests.rs"]
mod tests;
