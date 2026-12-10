//! The hub's side of the accounts' trust logs (`docs/trust.md`, "The relay"): `GET` and `POST
//! /v1/log` answered from each account's [`AccountLog`], the tip said on every link of the
//! account after its hello and after each entry taken, a device the log removed cut off (4410),
//! a token renewed on the link (`{"auth"}`), and the lies a case tells through it: a log rolled
//! back, or a different log shown to each device from a moment on.

use super::{Command, Hub};
use crate::relay::Lie;
use crate::relay::admit::{bearer, expires};
use crate::relay::log::{AccountLog, Refused};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::mpsc::SyncSender;

/// What the hub is asked of the logs.
pub(in crate::relay) enum TrustCall {
    /// `GET /v1/log?after=<after>` with a bearer of `account`.
    Get {
        account: String,
        token: String,
        after: usize,
        reply: SyncSender<String>,
    },
    /// `POST /v1/log`: the status and body of the answer.
    Post {
        account: String,
        token: String,
        entry: Vec<u8>,
        reply: SyncSender<(u16, String)>,
    },
    /// A text frame a link said.
    Said { conn: u64, text: String },
    /// A case's lie, from now on (`None`: the truth again).
    Lie(Option<Lie>),
    /// The entries of an account's log, as posted.
    Seq(String, SyncSender<usize>),
}

/// The logs and what is said of them.
#[derive(Default)]
pub(in crate::relay) struct Trust {
    pub(super) origin: String,
    logs: BTreeMap<String, AccountLog>,
    lie: Option<Lie>,
    /// Under [`Lie::Fork`]: each account's log when the lie was told, and each device's own
    /// log since.
    forked: BTreeMap<String, AccountLog>,
    views: BTreeMap<(String, String), AccountLog>,
    /// Which device each bearer is, learnt from its sockets' proofs.
    pub(super) tokens: BTreeMap<String, String>,
}

impl Hub {
    pub(super) fn trust_call(&mut self, call: TrustCall) {
        match call {
            TrustCall::Get {
                account,
                token,
                after,
                reply,
            } => {
                let device = self.trust.tokens.get(&token).cloned();
                let page = self.shown(&account, device.as_deref()).page(after);
                let _left = reply.try_send(page.to_string());
            }
            TrustCall::Post {
                account,
                token,
                entry,
                reply,
            } => {
                let answer = self.post(&account, &token, &entry);
                let _left = reply.try_send(answer);
            }
            TrustCall::Said { conn, text } => self.said(conn, &text),
            TrustCall::Lie(lie) => {
                if lie == Some(Lie::Fork) {
                    self.trust.forked = self.trust.logs.clone();
                    self.trust.views.clear();
                }
                self.trust.lie = lie;
                let accounts: BTreeSet<String> =
                    self.open().map(|link| link.account.clone()).collect();
                for account in accounts {
                    self.announce(&account);
                }
            }
            TrustCall::Seq(account, reply) => {
                let seq = self.trust.logs.get(&account).map_or(0, AccountLog::seq);
                let _left = reply.try_send(seq);
            }
        }
    }

    /// Whether `account`'s log, as it truly is, holds `device`.
    pub(super) fn trusted(&self, account: &str, device: &str) -> bool {
        (self.trust.logs.get(account)).is_some_and(|log| log.trusts(device))
    }

    /// The log `device` of `account` is shown, lies included.
    fn shown(&self, account: &str, device: Option<&str>) -> AccountLog {
        let truth = self.trust.logs.get(account).cloned().unwrap_or_default();
        match self.trust.lie {
            None => truth,
            Some(Lie::Rollback(keep)) => truth.first(keep),
            Some(Lie::Fork) => device
                .and_then(|device| (self.trust.views).get(&(account.into(), device.into())))
                .or_else(|| self.trust.forked.get(account))
                .cloned()
                .unwrap_or(truth),
        }
    }

    /// `POST /v1/log`: taken (201), stale (409) or refused (400), and what follows a take.
    fn post(&mut self, account: &str, token: &str, entry: &[u8]) -> (u16, String) {
        let device = self.trust.tokens.get(token).cloned();
        let before = self.trusted_of(account);
        let now = super::unix_millis() / 1000;
        let log = match (self.trust.lie, &device) {
            (Some(Lie::Fork), Some(device)) => {
                let view = self.shown(account, Some(device));
                let key = (account.to_owned(), device.clone());
                self.trust.views.entry(key).or_insert(view)
            }
            _ => self.trust.logs.entry(account.to_owned()).or_default(),
        };
        let answer = match log.post(entry, now) {
            Ok(()) => (201, log.tip().to_string()),
            Err(Refused::Stale) => return (409, log.tip().to_string()),
            Err(Refused::Bad(reason)) => return (400, json!({ "error": reason }).to_string()),
        };
        let after = self.trusted_of(account);
        self.announce(account);
        for removed in before.difference(&after) {
            self.cut(removed);
        }
        for added in after.difference(&before) {
            self.replay(account, added);
        }
        self.wake();
        answer
    }

    fn trusted_of(&self, account: &str) -> BTreeSet<String> {
        let log = self.trust.logs.get(account);
        log.map_or_else(BTreeSet::new, |log| log.devices().cloned().collect())
    }

    /// The log's tip on every open link of `account`, each as its device is shown it.
    pub(super) fn announce(&self, account: &str) {
        for link in self.open().filter(|link| link.account == account) {
            let _gone = link
                .commands
                .try_send(Command::Text(self.tip(account, &link.device)));
        }
    }

    /// `{"log":{"seq","head"}}` as `device` is shown it.
    pub(super) fn tip(&self, account: &str, device: &str) -> String {
        json!({ "log": self.shown(account, Some(device)).tip() }).to_string()
    }

    /// Every socket of a device the log removed, closed 4410.
    fn cut(&self, device: &str) {
        for (owner, commands) in self.conns.values() {
            if owner == device {
                let _gone = commands.try_send(Command::Close(4410, "removed".into()));
            }
        }
    }

    /// A text frame on a link: a renewed token, or a step of an enrolment.
    fn said(&mut self, conn: u64, text: &str) {
        let Some(link) = self.open().find(|link| link.conn == conn) else {
            return;
        };
        let (account, device, commands) = (
            link.account.clone(),
            link.device.clone(),
            link.commands.clone(),
        );
        let Ok(value) = serde_json::from_str::<Value>(text) else {
            return;
        };
        if let Some(token) = value.get("auth").and_then(Value::as_str) {
            let admitted = bearer(Some(&format!("Bearer {token}")), &self.trust.origin);
            let said = match admitted.filter(|(_, of)| *of == account) {
                Some((token, _)) => {
                    let exp = expires(&token).unwrap_or_default();
                    self.trust.tokens.insert(token, device);
                    Command::Text(json!({ "authOk": { "exp": exp } }).to_string())
                }
                None => Command::Close(4401, "token".into()),
            };
            let _gone = commands.try_send(said);
        } else if let Some(Value::Object(steps)) = value.get("enroll")
            && let Some((step, body)) = steps.iter().next()
            && steps.len() == 1
        {
            self.enroll(&account, &device, step, body.clone());
        }
    }
}
