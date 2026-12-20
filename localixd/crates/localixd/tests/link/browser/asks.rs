//! What a test browser waits for on a served stream: something the daemon tells, a request it
//! asks of the browser, the stream's close; and its answer to a request the daemon asked.

use serde_json::{Value, json};

use super::{Closed, Failure, Outcome, Session};

impl Session {
    /// Opens frames until the daemon tells `method`; its params.
    pub(crate) fn told(&mut self, method: &str) -> Result<Value, Failure> {
        loop {
            match self.heard()? {
                Ok(message) if message["method"] == method && message.get("id").is_none() => {
                    return Ok(message["params"].clone());
                }
                Ok(_) => {}
                Err(closed) => {
                    return Err(Failure(format!("{method}: the stream closed: {closed:?}")));
                }
            }
        }
    }

    /// The daemon's request `method` of this browser, among what it already sent (a request may
    /// come before the answer a request waited for) or else the next: its id and params.
    pub(crate) fn asked_by_daemon(&mut self, method: &str) -> Result<(Value, Value), Failure> {
        let asks = |message: &Value| message["method"] == method && message.get("id").is_some();
        if let Some(message) = self.daemon_messages().find(|message| asks(message)) {
            return Ok((message["id"].clone(), message["params"].clone()));
        }
        loop {
            match self.heard()? {
                Ok(message) if message["method"] == method && message.get("id").is_some() => {
                    return Ok((message["id"].clone(), message["params"].clone()));
                }
                Ok(_) => {}
                Err(closed) => return Err(Failure(format!("{method}: closed: {closed:?}"))),
            }
        }
    }

    /// Answers a request the daemon asked of this browser.
    pub(crate) fn reply(&mut self, id: &Value, result: &Value) -> Outcome {
        self.send(&json!({ "jsonrpc": "2.0", "id": id, "result": result }))
    }

    /// Opens frames until the stream closes; how it closed.
    pub(crate) fn closed(&mut self) -> Result<Closed, Failure> {
        loop {
            if let Err(closed) = self.heard()? {
                return Ok(closed);
            }
        }
    }
}
