//! Single-owner actor managing one ACP JSON-RPC connection to a local or remote `localixd serve`
//! (P2: no locks, bounded channel).

use std::collections::BTreeMap;

use futures::{SinkExt as _, StreamExt as _};
use localixd_transport::{LineSink, Lines};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tokio::sync::{mpsc, oneshot};

/// Bounded queue depth for outgoing JSON-RPC calls on one connection (S6).
const CHANNEL_DEPTH: usize = 64;

/// A JSON-RPC error returned by `localixd serve` or a transport failure.
#[derive(Debug, Clone)]
pub struct RpcCallError {
    /// JSON-RPC error code when the daemon answered with an error object.
    pub code: Option<i64>,
    /// Human-readable error message.
    pub message: String,
    /// True when the underlying connection closed or broke (so the pool should evict it).
    pub disconnected: bool,
}

impl RpcCallError {
    /// Constructs a transport-disconnection error.
    #[must_use]
    pub fn disconnected(message: impl Into<String>) -> Self {
        Self {
            code: None,
            message: message.into(),
            disconnected: true,
        }
    }

    /// Constructs a response-decoding error without marking the connection dead.
    #[must_use]
    pub fn decode(message: impl Into<String>) -> Self {
        Self {
            code: None,
            message: message.into(),
            disconnected: false,
        }
    }
}

enum Command {
    Call {
        method: &'static str,
        params: Value,
        reply: oneshot::Sender<Result<Value, RpcCallError>>,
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
        tokio::spawn(actor(lines, rx, BTreeMap::new(), 1));
        let handle = Self { tx };
        let hello = json!({
            "protocolVersion": 2,
            "info": { "name": "localixd-mcp", "version": env!("CARGO_PKG_VERSION") },
            "capabilities": { "_meta": localixd_contracts::meta::advertisement() },
        });
        let _init = handle.call("initialize", hello).await?;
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
        tokio::spawn(actor(lines, rx, pending, init_id.saturating_add(1)));
        let _init = wait
            .await
            .map_err(|_closed| RpcCallError::disconnected("connection to localixd closed"))??;
        Ok(Self { tx })
    }

    /// Whether the underlying connection task is still alive.
    #[must_use]
    pub fn is_alive(&self) -> bool {
        !self.tx.is_closed()
    }

    /// Sends one JSON-RPC request and waits for its result.
    ///
    /// # Errors
    /// Returns [`RpcCallError`] if the connection closed or the daemon replied with an error.
    pub async fn call(&self, method: &'static str, params: Value) -> Result<Value, RpcCallError> {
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
        let value = self.call(method, params).await?;
        serde_json::from_value(value)
            .map_err(|error| RpcCallError::decode(format!("{method} answer unreadable: {error}")))
    }

    /// Best-effort non-blocking request (used on `Drop` to close a cancelled terminal).
    pub fn fire(&self, method: &'static str, params: Value) {
        let _full = self.tx.try_send(Command::Fire { method, params });
    }
}

async fn actor(
    (mut sink, mut stream): Lines,
    mut rx: mpsc::Receiver<Command>,
    mut pending: BTreeMap<u64, oneshot::Sender<Result<Value, RpcCallError>>>,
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
    pending: &mut BTreeMap<u64, oneshot::Sender<Result<Value, RpcCallError>>>,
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

fn deliver_line(
    line: &str,
    pending: &mut BTreeMap<u64, oneshot::Sender<Result<Value, RpcCallError>>>,
) {
    let Ok(message) = serde_json::from_str::<Value>(line) else {
        return;
    };
    if message.get("method").is_some() {
        return;
    }
    let Some(id) = message.get("id").and_then(Value::as_u64) else {
        return;
    };
    let Some(tx) = pending.remove(&id) else {
        return;
    };
    if let Some(error) = message.get("error") {
        let code = error.get("code").and_then(Value::as_i64);
        let msg = error
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("request refused");
        let _gone = tx.send(Err(RpcCallError {
            code,
            message: msg.to_owned(),
            disconnected: false,
        }));
        return;
    }
    let result = message.get("result").cloned().unwrap_or(Value::Null);
    let _gone = tx.send(Ok(result));
}
