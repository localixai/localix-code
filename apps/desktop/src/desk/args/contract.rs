//! The `window` tool's contract every host shares (`packages/contracts/src/window-tool.json`):
//! its name, the vocabulary of actions and kinds, the words of a listing, and the fields every
//! host reads the same way. The app's schema takes those fields from it, so a host's tool and
//! this one never drift; what only the app has (pages, the board, layout) is its own.

use std::sync::OnceLock;

use serde_json::{Map, Value};

const CONTRACT: &str = include_str!("../../../../../packages/contracts/src/window-tool.json");

/// The contract, read once.
pub(crate) fn contract() -> &'static Value {
    static READ: OnceLock<Value> = OnceLock::new();
    READ.get_or_init(|| serde_json::from_str(CONTRACT).unwrap_or(Value::Null))
}

/// The shared fields, `action` and `kind` narrowed to `actions` and `kinds`.
pub(super) fn fields(actions: &[&str], kinds: &[&str]) -> Map<String, Value> {
    let mut fields = (contract()["fields"].as_object())
        .cloned()
        .unwrap_or_default();
    for (name, values) in [("action", actions), ("kind", kinds)] {
        if let Some(field) = fields.get_mut(name) {
            field["enum"] = values.iter().map(|value| Value::from(*value)).collect();
        }
    }
    fields
}

/// A word of a listing every host says alike (`window`, `nothing_open`).
pub(crate) fn listing(word: &str) -> &'static str {
    contract()["listing"][word].as_str().unwrap_or_default()
}

#[cfg(test)]
#[path = "contract_tests.rs"]
mod tests;
