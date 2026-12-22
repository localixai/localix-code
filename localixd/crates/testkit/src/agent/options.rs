//! The fake agent's session options: a model and a mode, both selects as real agents have them,
//! and a boolean; and what it says it can do.

use super::Options;
use super::error::RpcError;
use super::store::FakeSession;
use serde_json::{Value, json};

/// The models a session may offer, by value.
fn models() -> [Value; 2] {
    [
        json!({ "value": "fast", "name": "Fast" }),
        json!({ "value": "smart", "name": "Smart", "description": "Slower, better" }),
    ]
}

/// The options of `session`, as every answer that carries them gives them.
#[must_use]
pub(super) fn fake_options(session: &FakeSession) -> Value {
    let offered: Vec<Value> = models()
        .into_iter()
        .filter(|model| {
            session
                .models
                .as_ref()
                .is_none_or(|models| models.iter().any(|one| model["value"] == one.as_str()))
        })
        .collect();
    json!([
        {
            "configId": "model",
            "name": "Model",
            "category": "model",
            "type": "select",
            "currentValue": session.model,
            "options": offered,
        },
        {
            "configId": "mode",
            "name": "Mode",
            "category": "mode",
            "type": "select",
            "currentValue": session.mode,
            "options": [{ "value": "ask", "name": "Ask" }, { "value": "code", "name": "Code" }],
        },
        {
            "configId": "think",
            "name": "Think",
            "description": "Think before answering",
            "type": "boolean",
            "currentValue": session.think.unwrap_or(false),
        },
    ])
}

/// `session/set_config_option`: a value the option offers, or `-32602`.
///
/// # Errors
/// `-32602` naming the option (and the value, when the option has no such value).
pub(super) fn set_option(session: &mut FakeSession, params: &Value) -> Result<(), RpcError> {
    let config_id = &params["configId"];
    let options = fake_options(session);
    let option = options
        .as_array()
        .and_then(|all| all.iter().find(|one| &one["configId"] == config_id));
    let kind = option.map(|one| &one["type"]);
    let (asked, value) = (&params["type"], &params["value"]);
    if let (Some("boolean"), Some("boolean"), Some(think)) = (
        kind.and_then(Value::as_str),
        asked.as_str(),
        value.as_bool(),
    ) {
        session.think = Some(think);
        return Ok(());
    }
    let (Some(option), Some("id"), Some(value)) = (
        option.filter(|one| one["type"] == "select"),
        asked.as_str(),
        value.as_str(),
    ) else {
        return Err(RpcError::invalid_params(present(&[(
            "configId", config_id,
        )])));
    };
    let offered = option["options"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|item| {
            // A group's values are its options' (none of the fake's options is grouped).
            match item["options"].as_array() {
                Some(inner) => inner.iter().any(|one| one["value"] == value),
                None => item["value"] == value,
            }
        });
    if !offered {
        let data = present(&[("configId", config_id), ("value", &params["value"])]);
        return Err(RpcError::invalid_params(data));
    }
    if config_id == "model" {
        value.clone_into(&mut session.model);
    } else {
        value.clone_into(&mut session.mode);
    }
    Ok(())
}

/// An object of the fields that are there, as JavaScript writes one with `undefined` values.
fn present(fields: &[(&str, &Value)]) -> Value {
    let object = fields
        .iter()
        .filter(|(_, value)| !value.is_null())
        .map(|(key, value)| ((*key).to_owned(), (*value).clone()))
        .collect();
    Value::Object(object)
}

/// What the fake says it can do, the MCP transports it takes among it.
#[must_use]
pub(super) fn fake_capabilities(options: &Options) -> Value {
    let mcp: serde_json::Map<String, Value> = super::mcp::transports(options)
        .iter()
        .map(|transport| ((*transport).to_owned(), json!({})))
        .collect();
    json!({
        "session": {
            "prompt": { "image": {}, "embeddedContext": {} },
            "mcp": mcp,
            "delete": {},
        },
    })
}
