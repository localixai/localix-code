//! How a command reaches the sign-in: the running `serve` of the folder over its socket (as the
//! device `local`, which may manage the account), its changes heard as
//! `_ai.localix/auth/changed`; or, with no `serve` running, a keeper the command starts itself,
//! which keeps `account.json` the same way while the command runs. A notification the command
//! follows that comes while it waits for an answer is held for the wait after it, in order: a
//! `serve` writes both on one socket, and a request that ends before the command asks where it
//! stands is told before that answer. Of the whole states held so only the last is kept: it is
//! never older than the answer after it, since `serve` tells each state as it takes it and answers
//! from it a step later, and it may be newer, told while the answer was on its way.

use std::collections::VecDeque;
use std::path::Path;

use futures::{SinkExt as _, StreamExt as _};
use localixd_contracts::ext::account::AuthSnapshot;
use localixd_contracts::ext::notifications::{
    AuthChangedNote, Notify as _, TrustChangedNote, TrustRequestNoteOf,
};
use localixd_core::{AccountAnswer, AccountAsk, TrustAsk};
use localixd_transport::{LineSink, LineStream};
use serde_json::{Value, json};
use tokio::sync::watch;

use crate::account::AccountKeeper;
use crate::invite_serve::connect;
use crate::log::Logger;

/// The notifications a command waits for: one read on the way to an answer is held.
const FOLLOWED: [&str; 3] = [
    AuthChangedNote::NAME,
    TrustChangedNote::NAME,
    TrustRequestNoteOf::NAME,
];

/// The notifications that each say a whole state, so a later one makes an earlier one old.
const WHOLE: [&str; 2] = [AuthChangedNote::NAME, TrustChangedNote::NAME];

/// The most notifications held between two waits (S6); past it the oldest goes. A command waits
/// again after each answer, and holds one state of each kind and a request's few steps.
const HELD_MOST: usize = 64;

/// The way in.
pub(super) enum Way {
    /// Through the running `serve`.
    Serve {
        sink: LineSink,
        stream: LineStream,
        next: u64,
        /// Followed notifications read while an answer was awaited, oldest first.
        held: VecDeque<(String, Value)>,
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
        let mut held = VecDeque::new();
        let ends = (&mut sink, &mut stream, &mut held);
        request(ends, 1, "initialize", hello).await?;
        Ok(Some(Self::Serve {
            sink,
            stream,
            next: 1,
            held,
        }))
    }

    /// Whether a `serve` answers the calls.
    pub(super) const fn through_serve(&self) -> bool {
        matches!(self, Self::Serve { .. })
    }

    /// Asks `call`; its result as the wire carries it, or the error's words.
    pub(super) async fn call(&mut self, call: AccountAsk) -> Result<Value, String> {
        match self {
            Self::Serve {
                sink,
                stream,
                next,
                held,
            } => {
                *next += 1;
                let (method, params) = method(&call);
                request((sink, stream, held), *next, method, params).await
            }
            Self::Here { keeper, .. } => answered(keeper.ask(call).await),
        }
    }

    /// The next notification of `serve` named one of `names`, its method and params; none once
    /// the way is closed, or for a keeper of the command's own, which sends none.
    /// One held since the last wait comes first; those before it were passed over, as lines
    /// read now are.
    pub(super) async fn notified(&mut self, names: &[&str]) -> Option<(String, Value)> {
        let Self::Serve { stream, held, .. } = self else {
            return None;
        };
        while let Some((method, params)) = held.pop_front() {
            if names.contains(&method.as_str()) {
                return Some((method, params));
            }
        }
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
            Self::Serve { .. } => loop {
                let (_method, params) = self.notified(&[AuthChangedNote::NAME]).await?;
                if let Ok(snapshot) = serde_json::from_value(params) {
                    return Some(snapshot);
                }
            },
            Self::Here { changes, .. } => {
                changes.changed().await.ok()?;
                Some(changes.borrow_and_update().clone())
            }
        }
    }
}

/// Sends one request and reads lines until its answer: the result, or the error's message. A
/// followed notification read before it is held (a whole state in place of the one before it,
/// at most [`HELD_MOST`] in all); any other line that is not the answer is passed over.
async fn request(
    (sink, stream, held): (
        &mut LineSink,
        &mut LineStream,
        &mut VecDeque<(String, Value)>,
    ),
    id: u64,
    method: &str,
    params: Value,
) -> Result<Value, String> {
    let frame = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
    sink.send(frame.to_string())
        .await
        .map_err(|error| error.to_string())?;
    while let Some(line) = stream.next().await {
        let line = line.map_err(|error| error.to_string())?;
        let Ok(mut message) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        let note = message
            .get("method")
            .and_then(Value::as_str)
            .map(str::to_owned);
        if let Some(note) = note {
            if FOLLOWED.contains(&note.as_str()) && message.get("id").is_none() {
                if WHOLE.contains(&note.as_str()) {
                    held.retain(|(older, _)| *older != note);
                }
                if held.len() >= HELD_MOST {
                    held.pop_front();
                }
                let params = message.get_mut("params").map(Value::take);
                held.push_back((note, params.unwrap_or_default()));
            }
            continue;
        }
        if message.get("id") != Some(&json!(id)) {
            continue;
        }
        if let Some(error) = message.get("error") {
            let said = error.get("message").and_then(Value::as_str);
            return Err(said.unwrap_or("an error").to_owned());
        }
        return Ok(message.get("result").cloned().unwrap_or(Value::Null));
    }
    Err("the connection closed before the answer".to_owned())
}

/// The method and params of `call`.
fn method(call: &AccountAsk) -> (&'static str, Value) {
    match call {
        AccountAsk::Status => ("_ai.localix/auth/status", json!({})),
        AccountAsk::Begin(how) => ("_ai.localix/auth/begin", json!({ "how": how })),
        AccountAsk::Cancel(attempt) => ("_ai.localix/auth/cancel", json!({ "attemptId": attempt })),
        AccountAsk::SignOut => ("_ai.localix/auth/signOut", json!({})),
        AccountAsk::Machines => ("_ai.localix/machines/list", json!({})),
        AccountAsk::Remote(on) => ("_ai.localix/remote/set", json!({ "on": on })),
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

/// A way to a `serve` that writes `lines`, in order, then holds the socket open.
#[cfg(test)]
pub(super) fn serving(lines: Vec<String>) -> Way {
    let said = futures::stream::iter(lines.into_iter().map(Ok));
    let stream = Box::pin(said.chain(futures::stream::pending()));
    let sink = Box::pin(futures::sink::drain().sink_map_err(|never| match never {}));
    Way::Serve {
        sink,
        stream,
        next: 1,
        held: VecDeque::new(),
    }
}
