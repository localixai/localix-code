//! The MCP protocol the window's server speaks, with no I/O: one JSON-RPC message in, its answer
//! out (none for a notification), in the era the message is of (era.rs). It knows opening
//! (`initialize`, `server/discover`), `ping`, `tools/list` and `tools/call`; anything else is an
//! unknown method. The tools are a port (`Toolbox`), handed in by whoever serves: this module
//! knows none of them, and a tool that fails is a result the model reads (`isError`), never a
//! protocol error that ends its turn.

use base64::Engine as _;
use serde_json::{Value, json};

use super::Grant;
use super::era::{self, Era};

/// A tool as `tools/list` names it.
#[derive(Debug, Clone, PartialEq)]
pub struct Tool {
    pub name: &'static str,
    pub title: &'static str,
    pub description: String,
    /// Its arguments, as JSON Schema.
    pub input: Value,
    /// Whether no call of it changes anything: a host may then run it unasked.
    pub reads_only: bool,
}

/// What a tool call gives back: its text, a picture, and whether the call failed.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Output {
    pub text: String,
    /// A picture's bytes and their type (`image/jpeg`).
    pub image: Option<(Vec<u8>, String)>,
    pub failed: bool,
}

impl Output {
    /// A failure the model reads.
    pub fn failed(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            image: None,
            failed: true,
        }
    }
}

/// The tools a server offers: what they are, and a call of one by the holder of `grant`.
pub trait Toolbox: Send + Sync {
    /// What the server is for, which a host keeps in view: a line a group of tools.
    fn instructions(&self) -> String;
    fn tools(&self) -> Vec<Tool>;
    fn call(&self, grant: &Grant, name: &str, args: &Value) -> Output;
}

/// The answer to `message` from the holder of `grant`; none when it is a notification.
pub fn answer(tools: &dyn Toolbox, grant: &Grant, message: &Value) -> Option<Value> {
    let (Some(method), true) = (
        message["method"].as_str(),
        message["jsonrpc"] == "2.0" && message.is_object(),
    ) else {
        return Some(refused(
            &message["id"],
            -32600,
            "not a JSON-RPC request",
            None,
        ));
    };
    // A notification (no id) is taken and not answered: the server keeps no state to change.
    let id = message.get("id")?;
    let params = Some(&message["params"])
        .filter(|given| !given.is_null())
        .map_or_else(|| json!({}), Value::clone);
    let era = match era::of(method, &params) {
        Ok(era) => era,
        Err(refusal) => {
            let code = refusal.code;
            return Some(refused(id, code, refusal.message, refusal.data.as_ref()));
        }
    };
    let result = match (era, method) {
        (Era::Legacy, "initialize") => Ok(era::initialized(&params, &tools.instructions())),
        (Era::Legacy, "ping") => Ok(json!({})),
        (Era::Modern, "server/discover") => Ok(era::discovered(&tools.instructions())),
        // The tools are one page: there is no other for a cursor to name.
        (_, "tools/list") if !params["cursor"].is_null() => {
            Err((-32602, "no page is at that `cursor`".to_string()))
        }
        (_, "tools/list") => Ok(era.listed(json!({"tools": listed(tools)}))),
        (_, "tools/call") => called(tools, grant, &params).map(|result| era.complete(result)),
        (_, other) => Err((-32601, format!("no method `{other}`"))),
    };
    Some(match result {
        Ok(result) => json!({"jsonrpc": "2.0", "id": id, "result": result}),
        Err((code, why)) => refused(id, code, &why, None),
    })
}

fn listed(tools: &dyn Toolbox) -> Vec<Value> {
    (tools.tools().into_iter())
        .map(|tool| {
            json!({
                "name": tool.name,
                "title": tool.title,
                "description": tool.description,
                "inputSchema": tool.input,
                "annotations": {
                    "readOnlyHint": tool.reads_only,
                    "destructiveHint": !tool.reads_only,
                    "idempotentHint": tool.reads_only,
                    "openWorldHint": !tool.reads_only,
                },
            })
        })
        .collect()
}

/// A tool call: its name must be one offered and its arguments an object.
fn called(tools: &dyn Toolbox, grant: &Grant, params: &Value) -> Result<Value, (i64, String)> {
    let name = params["name"].as_str().unwrap_or_default();
    if !tools.tools().iter().any(|tool| tool.name == name) {
        return Err((-32602, format!("there is no tool `{name}`")));
    }
    let args = match params.get("arguments") {
        None | Some(Value::Null) => json!({}),
        Some(args) if args.is_object() => args.clone(),
        Some(_) => return Err((-32602, "`arguments` is a JSON object".into())),
    };
    Ok(result(&tools.call(grant, name, &args)))
}

/// An output as a tool result: its text, a picture as image content, a failure as `isError`.
fn result(output: &Output) -> Value {
    let mut content = vec![];
    if !output.text.is_empty() {
        content.push(json!({"type": "text", "text": output.text}));
    }
    if let Some((bytes, mime)) = &output.image {
        let data = base64::engine::general_purpose::STANDARD.encode(bytes);
        content.push(json!({"type": "image", "data": data, "mimeType": mime}));
    }
    if content.is_empty() {
        content.push(json!({"type": "text", "text": "Done."}));
    }
    match output.failed {
        true => json!({"content": content, "isError": true}),
        false => json!({"content": content}),
    }
}

fn refused(id: &Value, code: i64, message: &str, data: Option<&Value>) -> Value {
    let mut error = json!({"code": code, "message": message});
    if let Some(data) = data {
        error["data"] = data.clone();
    }
    json!({"jsonrpc": "2.0", "id": id, "error": error})
}

#[cfg(test)]
#[path = "protocol_tests.rs"]
mod tests;
