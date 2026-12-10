//! The hub's part in an enrolment (`docs/trust.md`, "A new device"): it passes the steps between
//! the new device (N) and the account's trusted devices and reads none of their keys. A `req`
//! from a device the log does not hold, naming the key its link proved, goes to every trusted
//! link with `from` added; the first `acc` takes it (the other trusted links are told `cancel
//! accepted`, and so is a later `acc`; one for a request unknown or past its five minutes is told
//! `cancel timeout`); `rev` goes to the one that accepted, `done` to N, a `cancel` to the other
//! side. A trusted device that links, or that the log adds, is sent the requests still waiting.

use super::Hub;
use super::{Command, Link};
use crate::relay::admit::device;
use localixd_contracts::wire::base64::decode_url;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::time::{Duration, Instant};

/// How long a request lives.
const REQUEST_LIVES: Duration = Duration::from_secs(300);

/// One request, by its `rid`.
pub(in crate::relay) struct Request {
    account: String,
    from: String,
    accepted: Option<String>,
    at: Instant,
    /// The `req` frame as the trusted links are sent it.
    said: String,
}

/// The requests in flight, by `rid`.
pub(in crate::relay) type Requests = BTreeMap<String, Request>;

impl Hub {
    /// One step `device` of `account` said.
    pub(super) fn enroll(&mut self, account: &str, device: &str, step: &str, body: Value) {
        let Some(rid) = body.get("rid").and_then(Value::as_str).map(str::to_owned) else {
            return;
        };
        let trusted = self.trusted(account, device);
        let request = self
            .requests
            .get(&rid)
            .filter(|request| request.account == account);
        match step {
            "req" if !trusted && request.is_none() => self.request(account, device, &rid, body),
            "acc" if trusted => self.accept(account, device, &rid, &body),
            "rev" => {
                if let Some(Request {
                    from,
                    accepted: Some(by),
                    ..
                }) = request
                    && from == device
                {
                    self.send(by, &step_frame(step, &body));
                }
            }
            "done" => {
                if let Some(request) = request
                    && request.accepted.as_deref() == Some(device)
                {
                    let from = request.from.clone();
                    self.requests.remove(&rid);
                    self.send(&from, &step_frame(step, &body));
                }
            }
            "cancel" => self.cancelled(account, device, &rid, &body),
            _ => {}
        }
    }

    fn request(&mut self, account: &str, device: &str, rid: &str, mut body: Value) {
        let key = body.get("signPub").and_then(Value::as_str);
        let key: Option<[u8; 32]> = key.and_then(|key| decode_url(key).ok()?.try_into().ok());
        if key.is_none_or(|key| self::device(&key) != device) {
            return;
        }
        body["from"] = Value::from(device);
        let said = step_frame("req", &body);
        let request = Request {
            account: account.to_owned(),
            from: device.to_owned(),
            accepted: None,
            at: Instant::now(),
            said: said.clone(),
        };
        self.requests.insert(rid.to_owned(), request);
        self.to_trusted(account, &[device], &said);
    }

    fn accept(&mut self, account: &str, device: &str, rid: &str, body: &Value) {
        let live = self
            .requests
            .get_mut(rid)
            .filter(|request| request.account == account && request.at.elapsed() < REQUEST_LIVES);
        let Some(request) = live else {
            self.send(device, &cancel(rid, "timeout"));
            return;
        };
        if request.accepted.is_some() {
            self.send(device, &cancel(rid, "accepted"));
            return;
        }
        request.accepted = Some(device.to_owned());
        let from = request.from.clone();
        self.send(&from, &step_frame("acc", body));
        self.to_trusted(account, &[device, &from], &cancel(rid, "accepted"));
    }

    fn cancelled(&mut self, account: &str, device: &str, rid: &str, body: &Value) {
        let Some(request) = self.requests.get(rid).filter(|r| r.account == account) else {
            return;
        };
        let said = step_frame("cancel", body);
        if request.from == device {
            match request.accepted.clone() {
                Some(by) => self.send(&by, &said),
                None => self.to_trusted(account, &[device], &said),
            }
        } else if self.trusted(account, device)
            && request.accepted.as_deref().is_none_or(|by| by == device)
        {
            let from = request.from.clone();
            self.send(&from, &said);
        } else {
            return;
        }
        self.requests.remove(rid);
    }

    /// The requests still waiting, sent to a trusted device that linked or was added.
    pub(super) fn replay(&self, account: &str, device: &str) {
        let waiting = self.requests.values().filter(|request| {
            request.account == account && request.from != device && request.accepted.is_none()
        });
        for request in waiting {
            self.send(device, &request.said);
        }
    }

    /// `text` to every open trusted link of `account` but those of `except`.
    fn to_trusted(&self, account: &str, except: &[&str], text: &str) {
        let trusted = |link: &&Link| {
            link.account == account
                && !except.contains(&link.device.as_str())
                && self.trusted(account, &link.device)
        };
        for link in self.open().filter(trusted) {
            let _gone = link.commands.try_send(Command::Text(text.to_owned()));
        }
    }

    /// `text` on `device`'s newest open link.
    fn send(&self, device: &str, text: &str) {
        if let Some(link) = self.open().filter(|link| link.device == device).last() {
            let _gone = link.commands.try_send(Command::Text(text.to_owned()));
        }
    }
}

/// `{"enroll":{"<step>":<body>}}`.
fn step_frame(step: &str, body: &Value) -> String {
    json!({ "enroll": { step: body } }).to_string()
}

/// `{"enroll":{"cancel":{"rid","reason"}}}`.
fn cancel(rid: &str, reason: &str) -> String {
    step_frame("cancel", &json!({ "rid": rid, "reason": reason }))
}
