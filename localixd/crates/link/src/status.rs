//! `link.status.json`: how the running daemon's link to the relay fares, so `localixd link
//! --status` can say it without a connection of its own. Names the relay, never the credential. Pure: the shell passes each moment in and writes [`LinkStatus::text`]
//! whole; trusted only while a daemon answers on the home's socket.

use localixd_contracts::time::Timestamp;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::io::Report;

/// The link's state as the file says it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    /// No link: not signed in, or the relay off; also a link not reported on yet.
    Off,
    /// Up.
    Up,
    /// Down, dialling again.
    Down,
    /// A newer link of this device took the relay; not dialled again.
    Replaced,
}

/// The last reason the link went down, kept while it is up again.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LastError {
    /// Why.
    pub reason: String,
    /// When.
    pub at: Timestamp,
}

/// The status file's content, its fields in the file's order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkStatus {
    /// The daemon's process id.
    pub pid: u32,
    /// The link's state.
    pub state: State,
    /// When `state` last changed.
    pub since: Timestamp,
    /// The link in use, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// The last drop's reason.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_error: Option<LastError>,
}

impl LinkStatus {
    /// A daemon with no link yet: `off` since `at`.
    #[must_use]
    pub fn new(pid: u32, at: Timestamp) -> Self {
        Self {
            pid,
            state: State::Off,
            since: at,
            url: None,
            last_error: None,
        }
    }

    /// The link in use now (or none), `off` until it reports; the last error is kept only with
    /// a link.
    pub fn linked(&mut self, url: Option<&str>, at: Timestamp) {
        self.state = State::Off;
        self.since = at;
        self.url = url.map(str::to_owned);
        if url.is_none() {
            self.last_error = None;
        }
    }

    /// What the link reported; a stream refused does not change the link's own state.
    pub fn report(&mut self, report: &Report, at: Timestamp) {
        let state = match report {
            Report::Up => State::Up,
            Report::Down { reason, .. } | Report::TokenRefused { reason } => {
                self.last_error = Some(LastError {
                    reason: reason.clone(),
                    at: at.clone(),
                });
                State::Down
            }
            Report::Replaced => State::Replaced,
            Report::Refused { .. } | Report::Throttled { .. } => return,
        };
        if self.state != state {
            self.state = state;
            self.since = at;
        }
    }

    /// The file's text: one line of JSON, keys in the fields' order, those absent left out: the
    /// file's format.
    #[must_use]
    pub fn text(&self) -> String {
        // Plain strings and a number: nothing in it can fail to be written.
        let mut text = serde_json::to_string(self).unwrap_or_default();
        text.push('\n');
        text
    }

    /// The file read back: `None` for anything that is not an object with a known `state` and a
    /// `since`. Strict where only a hand-edited file would differ:
    /// `pid` must be a process id and the moments ISO 8601, as the daemon writes them; a `url`
    /// or `lastError` of another shape is left out.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        let value: Value = serde_json::from_str(text).ok()?;
        let state = State::deserialize(value.get("state")?).ok()?;
        let since = moment(value.get("since")?)?;
        let pid = u32::try_from(value.get("pid")?.as_u64()?).ok()?;
        let url = value.get("url").and_then(Value::as_str).map(str::to_owned);
        let last_error = value.get("lastError").and_then(|last| {
            Some(LastError {
                reason: last.get("reason")?.as_str()?.to_owned(),
                at: moment(last.get("at")?)?,
            })
        });
        Some(Self {
            pid,
            state,
            since,
            url,
            last_error,
        })
    }
}

fn moment(value: &Value) -> Option<Timestamp> {
    Timestamp::try_from(value.as_str()?.to_owned()).ok()
}

#[cfg(test)]
mod tests;
