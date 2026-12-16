//! How a command reaches the sign-in: the running `serve` of the folder over its socket (as the
//! device `local`, which may manage the account), its changes heard as
//! `_ai.localix/auth/changed`; or, with no `serve` running, a keeper the command starts itself,
//! which keeps `account.json` the same way while the command runs.

use std::path::Path;

use futures::StreamExt as _;
use localixd_contracts::ext::account::AuthSnapshot;
use localixd_contracts::ext::notifications::{AuthChangedNote, Notify as _};
use localixd_core::{AccountAnswer, AccountAsk, TrustAsk};
use localixd_transport::{LineSink, LineStream};
use serde_json::{Value, json};
use tokio::sync::watch;

use crate::account::AccountKeeper;
use crate::invite_serve::{connect, request};
use crate::log::Logger;

/// The way in.
pub(super) enum Way {
    /// Through the running `serve`.
    Serve {
        sink: LineSink,
        stream: LineStream,
        next: u64,
    },
    /// A keeper of the command's own.
    Here {
        keeper: AccountKeeper,
        changes: watch::Receiver<AuthSnapshot>,
    },
}

impl Way {
    /// Through the running `serve` of `home` when one answers, else a keeper of the command's
    /// own, signing in with the issuer `daemon.toml` names.
    pub(super) async fn open(home: &Path) -> Result<Self, String> {
        if let Some(way) = Self::serve(home).await? {
            return Ok(way);
        }
        let settings = crate::boot::daemon_settings(home).map_err(|error| error.to_string())?;
        let log = Logger::from_env(None);
        let keeper = AccountKeeper::start(home, settings.account.issuer(), None, log);
        let changes = keeper.changes();
        Ok(Self::Here { keeper, changes })
    }

    /// Through the running `serve` of `home`, said `initialize` to with the extension, so its
    /// changes are heard; none when no `serve` answers.
    pub(super) async fn serve(home: &Path) -> Result<Option<Self>, String> {
        let Some((mut sink, mut stream)) = connect(home).await else {
            return Ok(None);
        };
        let hello = json!({
            "protocolVersion": 2,
            "info": { "name": "localixd", "version": env!("CARGO_PKG_VERSION") },
            "capabilities": { "_meta": localixd_contracts::meta::advertisement() },
        });
        request(&mut sink, &mut stream, 1, "initialize", hello).await?;
        Ok(Some(Self::Serve {
            sink,
            stream,
            next: 1,
        }))
    }

    /// Whether a `serve` answers the calls.
    pub(super) const fn through_serve(&self) -> bool {
        matches!(self, Self::Serve { .. })
    }

    /// Asks `call`; its result as the wire carries it, or the error's words.
    pub(super) async fn call(&mut self, call: AccountAsk) -> Result<Value, String> {
        match self {
            Self::Serve { sink, stream, next } => {
                *next += 1;
                let (method, params) = method(&call);
                request(sink, stream, *next, method, params).await
            }
            Self::Here { keeper, .. } => answered(keeper.ask(call).await),
        }
    }

    /// The next notification of `serve` named one of `names`, its method and params; none once
    /// the way is closed, or for a keeper of the command's own, which sends none.
    pub(super) async fn notified(&mut self, names: &[&str]) -> Option<(String, Value)> {
        let Self::Serve { stream, .. } = self else {
            return None;
        };
        while let Some(Ok(line)) = stream.next().await {
            let Ok(message) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            let method = message.get("method").and_then(Value::as_str);
            if let Some(method) = method.filter(|method| names.contains(method)) {
                let params = message.get("params").cloned().unwrap_or_default();
                return Some((method.to_owned(), params));
            }
        }
        None
    }

    /// The next change of the sign-in; none once the way is closed.
    pub(super) async fn changed(&mut self) -> Option<AuthSnapshot> {
        match self {
            Self::Serve { stream, .. } => {
                while let Some(Ok(line)) = stream.next().await {
                    let Ok(message) = serde_json::from_str::<Value>(&line) else {
                        continue;
                    };
                    if message.get("method") == Some(&json!(AuthChangedNote::NAME)) {
                        let params = message.get("params").cloned().unwrap_or_default();
                        if let Ok(snapshot) = serde_json::from_value(params) {
                            return Some(snapshot);
                        }
                    }
                }
                None
            }
            Self::Here { changes, .. } => {
                changes.changed().await.ok()?;
                Some(changes.borrow_and_update().clone())
            }
        }
    }
}

/// The method and params of `call`.
fn method(call: &AccountAsk) -> (&'static str, Value) {
    match call {
        AccountAsk::Status => ("_ai.localix/auth/status", json!({})),
        AccountAsk::Begin(how) => ("_ai.localix/auth/begin", json!({ "how": how })),
        AccountAsk::Cancel(attempt) => ("_ai.localix/auth/cancel", json!({ "attemptId": attempt })),
        AccountAsk::SignOut => ("_ai.localix/auth/signOut", json!({})),
        AccountAsk::Machines => ("_ai.localix/machines/list", json!({})),
        AccountAsk::Trust(ask) => trust_method(ask),
    }
}

/// The method and params of a trust log's call.
fn trust_method(ask: &TrustAsk) -> (&'static str, Value) {
    match ask {
        TrustAsk::State => ("_ai.localix/trust/state", json!({})),
        TrustAsk::Requests => ("_ai.localix/trust/requests", json!({})),
        TrustAsk::Approve { code, rid, grant } => {
            let mut params = json!({ "code": code });
            if let Some(rid) = rid {
                params["rid"] = json!(rid);
            }
            if let Some(grant) = grant {
                params["grant"] = serde_json::to_value(grant).unwrap_or_default();
            }
            ("_ai.localix/trust/approve", params)
        }
        TrustAsk::Deny(rid) => ("_ai.localix/trust/deny", json!({ "rid": rid })),
        TrustAsk::Remove(device) => ("_ai.localix/trust/remove", json!({ "device": device })),
        TrustAsk::Rename { device, name } => (
            "_ai.localix/trust/rename",
            json!({ "device": device, "name": name }),
        ),
        TrustAsk::Join { enroll_key } => (
            "_ai.localix/trust/join",
            match enroll_key {
                Some(key) => json!({ "enrollKey": key }),
                None => json!({}),
            },
        ),
        TrustAsk::EnrollKey { label, ttl_seconds } => (
            "_ai.localix/trust/enrollKey",
            match ttl_seconds {
                Some(ttl) => json!({ "label": label, "ttlSeconds": ttl }),
                None => json!({ "label": label }),
            },
        ),
        TrustAsk::Reset => ("_ai.localix/trust/reset", json!({})),
    }
}

/// The keeper's answer as the wire would carry it.
fn answered(answer: AccountAnswer) -> Result<Value, String> {
    let value = |result: Result<Value, serde_json::Error>| result.map_err(|e| e.to_string());
    match answer {
        AccountAnswer::Status(snapshot) => value(serde_json::to_value(*snapshot)),
        AccountAnswer::Begun(begun) => value(serde_json::to_value(*begun)),
        AccountAnswer::Cancelled | AccountAnswer::Done => Ok(json!({})),
        AccountAnswer::SignedOut(done) => value(serde_json::to_value(done)),
        AccountAnswer::SignedIn => Err("already signed in; sign out first".to_owned()),
        AccountAnswer::UnknownAttempt => Err("no such sign-in attempt waits".to_owned()),
        AccountAnswer::Machines(list) => value(serde_json::to_value(*list)),
        AccountAnswer::Trust(state) => value(serde_json::to_value(*state)),
        AccountAnswer::Requests(requests) => value(serde_json::to_value(*requests)),
        AccountAnswer::EnrollKey(key) => value(serde_json::to_value(*key)),
        AccountAnswer::Approved(joined) => value(serde_json::to_value(*joined)),
        AccountAnswer::Refused(words)
        | AccountAnswer::Unusable(words)
        | AccountAnswer::Failed(words) => Err(words),
    }
}
