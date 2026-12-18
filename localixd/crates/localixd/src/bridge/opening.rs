//! The bridge's first exchange: the client's `initialize` carried to `serve` and its answer held
//! until it is judged (`judged`). A `serve` older than this build that says it holds no turn and
//! no running terminal (`probe`) is ended as `localixd stop` ends one (`crate::stop::end`) and
//! this build's started in its place (`crate::autostart`); the same `initialize` is carried to
//! it, so the client reads one answer, the new one's. Ending a `serve` ends what runs in it, so
//! one that holds work, or cannot say, is kept: the client reads its answer with
//! `ai.localix/outdated` (`idle::annotated`), and a person chooses whether to restart it. The
//! check sits on the forwarded answer rather than on a question of the bridge's own: the client's
//! line is sent once to each `serve`, nothing else of the client's is read until the answer is
//! judged (its later lines wait in its pipe), and nothing of the old `serve`'s reaches it once
//! that one is ended; so no client frame is dropped or sent twice, and no extra connection or
//! request is made of a `serve` that is current. At most one `serve` is replaced in a run: a
//! replacement still older, or one that could not be made, is carried on with and said in the
//! log. The pid signalled is the one the claim named before the old `serve` answered, and only
//! while that one still holds the socket, so a `serve` another `acp` started meanwhile is left
//! alone; a claim with no pid is never signalled.

use std::borrow::Cow;
use std::collections::BTreeMap;
use std::path::Path;

use futures::{SinkExt as _, StreamExt as _};
use localixd_core::{Level, Log};
use localixd_transport::{LineStream, Lines, Socket};
use serde::Deserialize;
use serde_json::Value;

use localixd_contracts::meta::OutdatedIdle;

use super::idle;
use super::judged::{self, Judged};
use crate::log::Logger;

/// Where a new `serve` is reached, should the one reached first be older.
#[derive(Clone, Copy)]
pub struct Reach<'a> {
    /// The daemon's folder.
    pub home: &'a Path,
    /// Its socket.
    pub socket: &'a Path,
    /// The address a client asks on it.
    pub url: &'a str,
    /// The environment a started `serve` is given.
    pub env: &'a BTreeMap<String, String>,
    /// The log.
    pub log: Logger,
}

/// What the first exchange carried, for the bridge's books (`Owed`): the client's lines sent to
/// `serve`, then the lines from `serve` still to be written to the client.
#[derive(Default)]
pub struct Opened {
    /// Sent to the `serve` carried on with.
    pub sent: Vec<String>,
    /// From it, the `initialize` answer last.
    pub received: Vec<String>,
}

/// The request half of a line: its id and method.
#[derive(Deserialize)]
struct Request<'a> {
    id: Option<Value>,
    #[serde(borrow)]
    method: Option<Cow<'a, str>>,
}

/// The id of `line` when it is a request for `method`.
fn request_id(line: &str, method: &str) -> Option<Value> {
    let request = serde_json::from_str::<Request<'_>>(line).ok()?;
    (request.method.as_deref() == Some(method))
        .then_some(request.id)
        .flatten()
}

/// The id of `line` when it is an answer.
fn answer_id(line: &str) -> Option<Value> {
    let answer = serde_json::from_str::<Request<'_>>(line).ok()?;
    answer.method.is_none().then_some(answer.id).flatten()
}

/// Carries the client's first line to `daemon` and, when it is `initialize`, holds the answer
/// until the `serve` that gave it is judged; the `serve` carried on with and what was carried.
/// The stream from `serve` is fused: one that ended reads as ended again.
///
/// # Errors
/// A side that cannot be read or written, or a `serve` ended with none to take its place.
pub async fn open(
    from_stdin: &mut LineStream,
    daemon: Lines,
    reach: Reach<'_>,
) -> std::io::Result<(Lines, Opened)> {
    let (mut to_daemon, from_daemon) = daemon;
    let from_daemon: LineStream = Box::pin(from_daemon.fuse());
    let Some(first) = from_stdin.next().await else {
        return Ok(((to_daemon, from_daemon), Opened::default()));
    };
    let first = first?;
    let Some(id) = request_id(&first, "initialize") else {
        to_daemon.send(first.clone()).await?;
        return Ok(((to_daemon, from_daemon), opened(first, Vec::new())));
    };
    let mut daemon = (to_daemon, from_daemon);
    let mut replaced = false;
    loop {
        // Read before it answers, while it surely holds the socket.
        let named = Socket::claimed_pid(reach.socket).await.ok().flatten();
        daemon.0.send(first.clone()).await?;
        let received = answered(&mut daemon.1, &id).await?;
        let judged = received
            .last()
            .map_or(Judged::Unknown, |answer| judged::judge(&first, answer));
        let Judged::Older(behind) = judged else {
            return Ok((daemon, opened(first, received)));
        };
        let said = Log::new(Level::Warn, "serve.older").with("reason", &behind);
        reach.log.write(&said.with("replacing", !replaced));
        if replaced {
            return Ok((daemon, opened(first, received)));
        }
        replaced = true;
        let idle = held(reach, received.last()).await;
        let replacing = match idle {
            OutdatedIdle::Yes => replace(reach, named).await,
            OutdatedIdle::No | OutdatedIdle::Unknown => {
                let why = if idle == OutdatedIdle::No {
                    "it holds a turn or a terminal"
                } else {
                    "it cannot say whether it holds a turn or a terminal"
                };
                let kept = Log::new(Level::Warn, "serve.kept").with("reason", why);
                reach.log.write(&kept);
                Replaced::Kept
            }
        };
        match replacing {
            Replaced::New((to, from)) => daemon = (to, Box::pin(from.fuse())),
            Replaced::Kept => {
                let received = outdated(received, idle);
                return Ok((daemon, opened(first, received)));
            }
            Replaced::Gone => {
                return Err(std::io::Error::other(
                    "the older serve ended and no other could be reached",
                ));
            }
        }
    }
}

/// Whether the older `serve` that gave `answer` holds work: asked of it only when its protocol
/// says turns in its list (`idle::says_turns`).
async fn held(reach: Reach<'_>, answer: Option<&String>) -> OutdatedIdle {
    let answer = answer.and_then(|line| serde_json::from_str::<Value>(line).ok());
    if answer.as_ref().is_some_and(idle::says_turns) {
        super::probe::idle(reach.socket, reach.url).await
    } else {
        OutdatedIdle::Unknown
    }
}

/// What `serve` said, its `initialize` answer last, that answer saying the `serve` is outdated.
fn outdated(mut received: Vec<String>, idle: OutdatedIdle) -> Vec<String> {
    if let Some(answer) = received.last_mut() {
        *answer = idle::annotated(answer, idle);
    }
    received
}

/// The client's first line sent, and what `serve` said to it.
fn opened(first: String, received: Vec<String>) -> Opened {
    Opened {
        sent: vec![first],
        received,
    }
}

/// What `serve` says until its answer to `id`, that answer last; less when it ends first.
async fn answered(from_daemon: &mut LineStream, id: &Value) -> std::io::Result<Vec<String>> {
    let mut received = Vec::with_capacity(1);
    while let Some(line) = from_daemon.next().await {
        let line = line?;
        let answers = answer_id(&line).as_ref() == Some(id);
        received.push(line);
        if answers {
            break;
        }
    }
    Ok(received)
}

/// How a replacement went.
enum Replaced {
    /// A new `serve` answers: carry on with it.
    New(Lines),
    /// The old one was not ended: carry on with it.
    Kept,
    /// The old one ended, and none could be reached after.
    Gone,
}

/// Ends the older `serve` (the pid `named` before it answered) and reaches a new one.
async fn replace(reach: Reach<'_>, named: Option<u32>) -> Replaced {
    let Some(pid) = named else {
        let why = "its claim wrote no pid: nothing is signalled";
        reach
            .log
            .write(&Log::new(Level::Warn, "serve.kept").with("reason", why));
        return Replaced::Kept;
    };
    match crate::stop::end(reach.socket, Some(pid)).await {
        Ok(ended) => {
            let ended = ended.map_or_else(|| "none".to_owned(), |pid| pid.to_string());
            reach
                .log
                .write(&Log::new(Level::Info, "serve.ended").with("pid", ended));
        }
        Err(why) => {
            reach
                .log
                .write(&Log::new(Level::Warn, "serve.kept").with("reason", why));
            return Replaced::Kept;
        }
    }
    let (home, socket, url, env, log) = (reach.home, reach.socket, reach.url, reach.env, reach.log);
    match crate::autostart::reach(home, socket, url, env, log).await {
        Some(new) => {
            let pid = Socket::claimed_pid(socket).await.ok().flatten();
            let pid = pid.map_or_else(|| "unknown".to_owned(), |pid| pid.to_string());
            log.write(&Log::new(Level::Info, "serve.replaced").with("pid", pid));
            Replaced::New(new)
        }
        None => Replaced::Gone,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_request_for_the_method_has_its_id_read() {
        let asked = r#"{"jsonrpc":"2.0","id":0,"method":"initialize","params":{}}"#;
        assert_eq!(request_id(asked, "initialize"), Some(Value::from(0)));
        assert_eq!(request_id(asked, "session/new"), None);
        let told = r#"{"jsonrpc":"2.0","method":"initialize","params":{}}"#;
        assert_eq!(request_id(told, "initialize"), None);
        let answer = r#"{"jsonrpc":"2.0","id":0,"result":{}}"#;
        assert_eq!(answer_id(answer), Some(Value::from(0)));
        assert_eq!(answer_id(asked), None);
    }
}
