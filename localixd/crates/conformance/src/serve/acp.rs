//! An ACP client of a running `serve`, held open by a case: `localixd acp` (this machine) or
//! `localixd acp --machine <device>` (another machine of the account, through the relay), one
//! request at a time, its notifications kept, and its end seen when the daemon closes it.

use super::{WITHIN, command};
use crate::{Failure, Home};
use serde_json::{Value, json};
use std::io::Write as _;
use std::path::Path;
use std::process::{Child, ChildStdin, Stdio};
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};

/// A running `localixd acp …`.
#[derive(Debug)]
pub struct Acp {
    child: Option<Child>,
    stdin: Option<ChildStdin>,
    lines: Receiver<String>,
    next_id: u64,
    notes: Vec<Value>,
    initialized: Value,
}

impl Acp {
    /// Starts `localixd <args>` in `home` and initializes it as a v2 client.
    ///
    /// # Errors
    /// A [`Failure`] when it does not start or `initialize` is not answered with a result.
    pub fn start(binary: &Path, home: &Home, args: &[&str]) -> Result<Self, Failure> {
        let mut child = command(binary, home)
            .args(args)
            .env("LOCALIXD_LOG", "warn")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| Failure(format!("{args:?} did not start: {error}")))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| Failure("no stdout".into()))?;
        let mut acp = Self {
            stdin: child.stdin.take(),
            child: Some(child),
            lines: crate::stdio::lines_of(stdout)?,
            next_id: 0,
            notes: Vec::new(),
            initialized: Value::Null,
        };
        let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
        let info = json!({ "name": "conformance", "version": "0" });
        let params = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
        let answer = acp.request("initialize", &params)?;
        if answer.get("result").is_none() {
            return Err(Failure(format!("{args:?}: initialize answered {answer}")));
        }
        acp.initialized = answer;
        Ok(acp)
    }

    /// Sends a request and waits up to 30 s for its answer, keeping what is notified meanwhile.
    ///
    /// # Errors
    /// A [`Failure`] when it cannot be sent or no answer comes.
    pub fn request(&mut self, method: &str, params: &Value) -> Result<Value, Failure> {
        let id = self.call(method, params)?;
        let until = Instant::now() + WITHIN;
        loop {
            let left = until.saturating_duration_since(Instant::now());
            let line = (self.lines.recv_timeout(left))
                .map_err(|error| Failure(format!("{method}: no answer ({error})")))?;
            let Ok(message) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if message.get("id") == Some(&json!(id)) {
                return Ok(message);
            }
            if message.get("method").is_some() && message.get("id").is_none() {
                self.notes.push(message);
            }
        }
    }

    /// Sends a request and does not wait for its answer (a turn a client starts and leaves):
    /// its id.
    ///
    /// # Errors
    /// A [`Failure`] when it cannot be sent.
    pub fn call(&mut self, method: &str, params: &Value) -> Result<u64, Failure> {
        self.next_id += 1;
        let id = self.next_id;
        let line = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        let stdin = self
            .stdin
            .as_mut()
            .ok_or_else(|| Failure("stdin closed".into()))?;
        writeln!(stdin, "{line}")
            .and_then(|()| stdin.flush())
            .map_err(|error| Failure(format!("{method}: {error}")))?;
        Ok(id)
    }

    /// Reads until the daemon asks this client `method` (a request to it, left unanswered): its
    /// params.
    ///
    /// # Errors
    /// A [`Failure`] when it is not asked within 30 s.
    pub fn asked(&mut self, method: &str) -> Result<Value, Failure> {
        let until = Instant::now() + WITHIN;
        loop {
            let left = until.saturating_duration_since(Instant::now());
            let line = (self.lines.recv_timeout(left))
                .map_err(|error| Failure(format!("{method}: not asked ({error})")))?;
            let Ok(message) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if message["method"] == method && message.get("id").is_some() {
                return Ok(message["params"].clone());
            }
        }
    }

    /// The daemon's answer to this client's `initialize`.
    #[must_use]
    pub const fn initialized(&self) -> &Value {
        &self.initialized
    }

    /// The notifications heard so far, in order.
    #[must_use]
    pub fn notes(&self) -> &[Value] {
        &self.notes
    }

    /// Whether the daemon ended the connection (its stdout closed) within `within`; what it
    /// said meanwhile is dropped.
    #[must_use]
    pub fn ended_within(&mut self, within: Duration) -> bool {
        let until = Instant::now() + within;
        loop {
            let left = until.saturating_duration_since(Instant::now());
            match self.lines.recv_timeout(left) {
                Ok(_) => {}
                Err(RecvTimeoutError::Disconnected) => return true,
                Err(RecvTimeoutError::Timeout) => return false,
            }
        }
    }
}

impl Drop for Acp {
    fn drop(&mut self) {
        if let Some(child) = self.child.take() {
            crate::stdio::stop(child, self.stdin.take(), Duration::from_secs(5));
        }
    }
}
