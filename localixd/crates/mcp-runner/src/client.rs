//! Single-owner actor managing one ACP JSON-RPC connection to a local or remote `localixd serve`
//! (P2: no locks, bounded channel).

mod error;

use std::collections::BTreeMap;
use std::time::Duration;

use futures::{SinkExt as _, StreamExt as _};
use localixd_transport::{LineSink, Lines};
use serde::de::DeserializeOwned;
use serde_json::value::RawValue;
use serde_json::{Value, json};
use tokio::sync::{mpsc, oneshot};
use tokio::task::AbortHandle;

use crate::answer;
pub use error::RpcCallError;

/// Bounded queue depth for outgoing JSON-RPC calls on one connection (S6).
const CHANNEL_DEPTH: usize = 64;

/// How long a call may go unanswered before the computer is asked whether it still answers at all: a
/// change may wait a minute for the one before it, and longer for its owner's yes.
const QUIET: Duration = Duration::from_secs(60);
/// How long it has to answer that: the answer comes after what is on its way already, the largest
/// message on a slow link among it.
const ANSWERS_WITHIN: Duration = Duration::from_secs(120);

/// Where a call's answer goes: its result as text, read by the caller as what it asked for.
type Reply = oneshot::Sender<Result<Box<RawValue>, RpcCallError>>;

/// The calls not answered yet, by their request's id.
type Pending = BTreeMap<u64, Reply>;

enum Command {
    Call {
        method: &'static str,
        params: Value,
        reply: Reply,
    },
    Fire {
        method: &'static str,
        params: Value,
    },
}

/// Cheaply cloneable handle to an initialized ACP connection.
#[derive(Clone, Debug)]
pub struct ClientHandle {
    tx: mpsc::Sender<Command>,
    /// The connection's task, ended when the computer is found silent.
    task: AbortHandle,
}

impl ClientHandle {
    /// Builds the ACP v2 `initialize` JSON-RPC request frame with `id` and `client_name`.
    #[must_use]
    pub fn initialize_frame(id: u64, client_name: &str) -> String {
        json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": "initialize",
            "params": {
                "protocolVersion": 2,
                "info": { "name": client_name, "version": env!("CARGO_PKG_VERSION") },
                "capabilities": { "_meta": localixd_contracts::meta::advertisement() },
            }
        })
        .to_string()
    }

    /// Initializes ACP v2 over `lines` and spawns the single-owner connection task.
    ///
    /// # Errors
    /// Returns an error if the ACP `initialize` handshake fails.
    pub async fn connect(lines: Lines) -> Result<Self, RpcCallError> {
        let (tx, rx) = mpsc::channel(CHANNEL_DEPTH);
        let task = tokio::spawn(actor(lines, rx, BTreeMap::new(), 1)).abort_handle();
        let handle = Self { tx, task };
        let hello = json!({
            "protocolVersion": 2,
            "info": { "name": "localixd-mcp", "version": env!("CARGO_PKG_VERSION") },
            "capabilities": { "_meta": localixd_contracts::meta::advertisement() },
        });
        handle.call("initialize", hello).await?;
        Ok(handle)
    }

    /// Attaches to `lines` whose `initialize` request (with `init_id`) was already delivered in
    /// the Noise `IK` opening payload, waits for its JSON-RPC answer, and returns the live handle.
    ///
    /// # Errors
    /// Returns an error if the peer closes or refuses `initialize`.
    pub async fn attach_initialized(lines: Lines, init_id: u64) -> Result<Self, RpcCallError> {
        let (tx, rx) = mpsc::channel(CHANNEL_DEPTH);
        let (reply, wait) = oneshot::channel();
        let mut pending = BTreeMap::new();
        pending.insert(init_id, reply);
        let task = tokio::spawn(actor(lines, rx, pending, init_id.saturating_add(1)));
        let task = task.abort_handle();
        let _init = wait
            .await
            .map_err(|_closed| RpcCallError::disconnected("connection to localixd closed"))??;
        Ok(Self { tx, task })
    }

    /// Whether the underlying connection task is still alive.
    #[must_use]
    pub fn is_alive(&self) -> bool {
        !self.tx.is_closed()
    }

    /// Sends one JSON-RPC request and waits until it is done; what it answers is not read.
    ///
    /// # Errors
    /// Returns [`RpcCallError`] if the connection closed or the daemon replied with an error.
    pub async fn call(&self, method: &'static str, params: Value) -> Result<(), RpcCallError> {
        self.raw(method, params).await.map(drop)
    }

    /// The answer to one request, waited for as long as the computer answers others. A connection may
    /// stay open while nothing comes over it any more: a network that went away between here and
    /// the relay is told by nobody.
    async fn raw(
        &self,
        method: &'static str,
        params: Value,
    ) -> Result<Box<RawValue>, RpcCallError> {
        let mut answer = std::pin::pin!(self.ask(method, params));
        loop {
            if let Ok(answered) = tokio::time::timeout(QUIET, &mut answer).await {
                return answered;
            }
            let asked = self.ask("_ai.localix/machine/info", json!({}));
            if tokio::time::timeout(ANSWERS_WITHIN, asked).await.is_err() {
                // Every other call that waits on it ends too, and the next one connects anew.
                self.task.abort();
                return Err(RpcCallError::disconnected("the computer stopped answering"));
            }
        }
    }

    async fn ask(
        &self,
        method: &'static str,
        params: Value,
    ) -> Result<Box<RawValue>, RpcCallError> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(Command::Call {
                method,
                params,
                reply,
            })
            .await
            .map_err(|_closed| RpcCallError::disconnected("connection to localixd closed"))?;
        rx.await
            .map_err(|_closed| RpcCallError::disconnected("connection to localixd closed"))?
    }

    /// Sends one JSON-RPC request and decodes its result into `T`.
    ///
    /// # Errors
    /// Returns [`RpcCallError`] on RPC/transport failure or unexpected response shape.
    pub async fn call_typed<T: DeserializeOwned>(
        &self,
        method: &'static str,
        params: Value,
    ) -> Result<T, RpcCallError> {
        let raw = self.raw(method, params).await?;
        answer::decode(&raw).map_err(|why| format!("{method} answer unreadable: {why}").into())
    }

    /// Best-effort non-blocking request (used on `Drop` to close a cancelled terminal).
    pub fn fire(&self, method: &'static str, params: Value) {
        let _full = self.tx.try_send(Command::Fire { method, params });
    }
}

async fn actor(
    (mut sink, mut stream): Lines,
    mut rx: mpsc::Receiver<Command>,
    mut pending: Pending,
    mut next_id: u64,
) {
    loop {
        tokio::select! {
            cmd = rx.recv() => {
                let Some(cmd) = cmd else {
                    drop(sink.close().await);
                    break;
                };
                if !send_command(&mut sink, &mut pending, &mut next_id, cmd).await {
                    break;
                }
            }
            incoming = stream.next() => {
                let Some(Ok(line)) = incoming else {
                    break;
                };
                deliver_line(&line, &mut pending);
            }
        }
    }
    for (_, tx) in pending {
        let _gone = tx.send(Err(RpcCallError::disconnected(
            "the computer disconnected before answering",
        )));
    }
}

async fn send_command(
    sink: &mut LineSink,
    pending: &mut Pending,
    next_id: &mut u64,
    cmd: Command,
) -> bool {
    let id = *next_id;
    *next_id = next_id.saturating_add(1);
    let (method, params, reply) = match cmd {
        Command::Call {
            method,
            params,
            reply,
        } => (method, params, Some(reply)),
        Command::Fire { method, params } => (method, params, None),
    };
    let frame = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
    if let Err(error) = sink.send(frame.to_string()).await {
        if let Some(tx) = reply {
            let _gone = tx.send(Err(RpcCallError::disconnected(error.to_string())));
        }
        return false;
    }
    if let Some(tx) = reply {
        pending.insert(id, tx);
    }
    true
}

/// Hands the answer in `line`, if it is one, to the call that waits for it.
fn deliver_line(line: &str, pending: &mut Pending) {
    if let Some((id, answer)) = answer::read(line)
        && let Some(tx) = pending.remove(&id)
    {
        let _gone = tx.send(answer.taken());
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "test code")]
mod tests {
    use std::time::Duration;

    use futures::SinkExt as _;
    use localixd_contracts::ext::machine::MachineInfoResult;
    use serde_json::json;

    use super::RpcCallError;
    use crate::testing::{asked, connected};

    /// What a caller of `call` hears when the computer answers with `lines`, `ID` in them the
    /// request's id.
    async fn answered(lines: &[&str]) -> Result<(), RpcCallError> {
        let (client, mut computer) = connected().await;
        let call = client.call("_ai.localix/files/mkdir", json!({}));
        let answer = async {
            let (id, _mkdir) = asked(&mut computer).await;
            for line in lines {
                let line = line.replace("ID", &id.to_string());
                computer.0.send(line).await.unwrap();
            }
        };
        let both = async { tokio::join!(call, answer).0 };
        let heard = tokio::time::timeout(Duration::from_secs(5), both).await;
        heard.expect("the call was not answered").map(drop)
    }

    #[tokio::test]
    async fn an_answer_nobody_reads_is_taken_without_a_tree_of_it() {
        // Deeper than a tree is ever built.
        let nested = format!("{}{}", "[".repeat(200), "]".repeat(200));
        let line = format!(r#"{{"jsonrpc":"2.0","id":ID,"result":{nested}}}"#);
        answered(&[&line]).await.unwrap();
    }

    #[tokio::test(start_paused = true)]
    async fn a_computer_that_answers_other_calls_is_waited_for() {
        let (client, mut computer) = connected().await;
        let call = client.call_typed::<serde_json::Value>("_ai.localix/files/write", json!({}));
        let owner = async {
            let (write, _) = asked(&mut computer).await;
            for _ in 0..10 {
                let (id, method) = asked(&mut computer).await;
                assert_eq!(method, "_ai.localix/machine/info");
                let line = json!({ "jsonrpc": "2.0", "id": id, "result": {} });
                computer.0.send(line.to_string()).await.unwrap();
            }
            let line = json!({ "jsonrpc": "2.0", "id": write, "result": "yes" });
            computer.0.send(line.to_string()).await.unwrap();
        };
        assert_eq!(tokio::join!(call, owner).0.unwrap(), "yes");
        assert!(client.is_alive());
    }

    #[tokio::test(start_paused = true)]
    async fn a_computer_that_answers_nothing_is_given_up_with_its_connection() {
        let (client, _computer) = connected().await;
        let (one, other) = tokio::join!(
            client.call_typed::<serde_json::Value>("_ai.localix/files/write", json!({})),
            client.call("_ai.localix/terminals/wait", json!({})),
        );
        assert!(one.unwrap_err().disconnected && other.unwrap_err().disconnected);
        while client.is_alive() {
            tokio::task::yield_now().await;
        }
    }

    #[tokio::test]
    async fn only_the_answer_to_a_waiting_request_is_heard() {
        let refused = answered(&[
            "no json",
            r#"{"jsonrpc":"2.0","id":987654,"result":{}}"#,
            r#"{"jsonrpc":"2.0","id":"ID","result":{}}"#,
            r#"{"jsonrpc":"2.0","id":ID,"method":"a/request","params":{}}"#,
            r#"{"jsonrpc":"2.0","id":ID,"error":{"code":-32602,"message":"no such folder"}}"#,
        ])
        .await
        .unwrap_err();
        assert_eq!(refused.code, Some(-32602));
        assert_eq!(refused.message, "no such folder");
        assert!(!refused.disconnected);
    }

    #[tokio::test]
    async fn an_answer_of_more_values_than_any_call_has_is_not_decoded() {
        let (client, mut computer) = connected().await;
        let zeros = "0,".repeat(300_000);
        let answer = async {
            let (id, _info) = asked(&mut computer).await;
            let line = format!(
                r#"{{"jsonrpc":"2.0","id":{id},"result":{{"os":"linux","kernel":"6","arch":"arm64",
                "name":"mini","hostname":"mini","cpus":1,"memory":1,"daemon":{{"version":"0.0.0",
                "startedAt":"2026-12-22T00:00:00.000Z","uptimeSeconds":1}},"_meta":{{"x":[{zeros}0]}}}}}}"#
            );
            let line = line.replace('\n', "");
            computer.0.send(line).await.unwrap();
        };
        let call = client.call_typed::<MachineInfoResult>("_ai.localix/machine/info", json!({}));
        let (heard, ()) = tokio::join!(call, answer);
        let refused = heard.unwrap_err();
        assert!(!refused.disconnected, "{refused:?}");
        assert!(refused.message.contains("too many values"), "{refused:?}");
    }
}
