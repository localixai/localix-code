//! The daemon's own contract, `ai.localix.schema.json` (`crates/contracts/tests/fixtures/`), in
//! the form ACP's schema has: `x-methods` grouped by the side that handles a message, `agent` (the
//! methods named `_ai.localix/*` a client calls, the daemon answers) and `client` (the one the
//! daemon calls on a client, and the notifications it sends), each entry naming its `request` and
//! `result` or its `notification` by a `$defs` reference; and the shape under each `ai.localix/*`
//! key of a `_meta` (`x-meta`, any of the places a key is used).

use super::{Shape, def, with_defs};
use crate::Direction;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::sync::OnceLock;

/// What every method of ours is named with.
pub(super) const PREFIX: &str = "_ai.localix/";

/// What every `_meta` key of ours is named with.
const META_PREFIX: &str = "ai.localix/";

/// The contract: the shape of each message of ours, and of each `_meta` key.
pub(crate) struct Ours {
    /// The contract as read, whose `$defs` the shapes are.
    doc: Value,
    /// (who sent it, kind, method) → that message's params or result.
    by_method: BTreeMap<(Direction, &'static str, String), Shape>,
    /// `_meta` key → its value.
    meta: BTreeMap<String, Shape>,
}

impl Ours {
    fn new(doc: Value) -> Self {
        let mut by_method = BTreeMap::new();
        // The side that handles a message: a client calls what the agent side handles, the
        // daemon calls what the client side handles.
        let sides = [
            ("agent", Direction::ToDaemon, Direction::FromDaemon),
            ("client", Direction::FromDaemon, Direction::ToDaemon),
        ];
        for (side, asks, answers) in sides {
            for (name, entry) in entries(&doc["x-methods"][side]) {
                if entry.get("request").is_some() {
                    let ask = (asks, "Request", name.clone());
                    by_method.insert(ask, named(&entry["request"]));
                    let answer = (answers, "Response", name);
                    by_method.insert(answer, named(&entry["result"]));
                } else {
                    let note = (Direction::FromDaemon, "Notification", name);
                    by_method.insert(note, named(&entry["notification"]));
                }
            }
        }
        let meta = entries(&doc["x-meta"])
            .map(|(key, places)| {
                let schemas: Vec<Value> = places
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|place| place["schema"].clone())
                    .collect();
                (key, Shape::new(json!({ "anyOf": schemas })))
            })
            .collect();
        Self {
            doc,
            by_method,
            meta,
        }
    }

    /// Who sends a request or a notification of ours named `method`: a client calls what
    /// `x-methods.agent` names, the daemon calls and sends what `x-methods.client` names.
    pub(crate) fn sender(&self, method: &str) -> Option<Direction> {
        self.by_method
            .keys()
            .find(|(_, kind, name)| *kind != "Response" && name == method)
            .map(|(direction, ..)| *direction)
    }

    /// What does not match in `value` under the contract's shape `$defs/<def>`, or under the
    /// `_meta` key `def` when it is one of ours; `None` when the contract names neither.
    pub(crate) fn def_mismatches(&self, def: &str, value: &Value) -> Option<Vec<String>> {
        if let Some(schema) = self.meta.get(def) {
            return Some(schema.mismatches(&self.doc, value));
        }
        self.doc["$defs"].get(def)?;
        Some(with_defs(&self.doc, &self::def(def)).mismatches(value))
    }

    /// What does not match in the `data` of an error answer whose code the contract names
    /// (`x-errors`): `-32003`, `-32011` and `-32012`. Any other error says nothing here.
    pub(crate) fn error_mismatches(&self, message: &Value) -> Vec<String> {
        let error = &message["error"];
        let Some(code) = error["code"].as_i64() else {
            return Vec::new();
        };
        let entry = &self.doc["x-errors"][code.to_string()];
        if !entry.is_object() {
            return Vec::new();
        }
        let data = with_defs(&self.doc, &entry["data"]);
        let found = data.mismatches(&error["data"]).into_iter();
        found
            .map(|mismatch| format!("error {code} data: {mismatch}"))
            .collect()
    }

    /// What does not match in the params or result (`body`) of a method of ours.
    pub(super) fn mismatches(
        &self,
        direction: Direction,
        kind: &'static str,
        method: &str,
        body: &Value,
    ) -> Vec<String> {
        let Some(schema) = self.by_method.get(&(direction, kind, method.to_owned())) else {
            return vec![format!(
                "{method}: no {kind} of this name goes this way in ai.localix.schema.json"
            )];
        };
        // JSON-RPC lets a call leave its params out; ours read that as `{}`.
        let empty = json!({});
        let body = if body.is_null() && kind != "Response" {
            &empty
        } else {
            body
        };
        let found = schema.mismatches(&self.doc, body).into_iter();
        found
            .map(|mismatch| format!("{method}: {mismatch}"))
            .collect()
    }

    /// What does not match under a `_meta` key of ours, at any depth of `message`.
    pub(super) fn meta_mismatches(&self, message: &Value) -> Vec<String> {
        let mut found = Vec::new();
        self.walk(message, &mut found);
        found
    }

    fn walk(&self, value: &Value, found: &mut Vec<String>) {
        match value {
            Value::Object(fields) => {
                if let Some(Value::Object(meta)) = fields.get("_meta") {
                    for (key, under) in meta.iter().filter(|(key, _)| key.starts_with(META_PREFIX))
                    {
                        if let Some(schema) = self.meta.get(key) {
                            let mismatches = schema.mismatches(&self.doc, under).into_iter();
                            found.extend(
                                mismatches.map(|mismatch| format!("_meta {key}: {mismatch}")),
                            );
                        }
                    }
                }
                fields.values().for_each(|inner| self.walk(inner, found));
            }
            Value::Array(items) => items.iter().for_each(|item| self.walk(item, found)),
            Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => {}
        }
    }
}

/// The shape a `x-methods` entry's reference (`"#/$defs/<Name>"`) points at.
fn named(reference: &Value) -> Shape {
    Shape::new(json!({ "$ref": reference }))
}

/// The entries of one of the contract's tables, by name.
fn entries(table: &Value) -> impl Iterator<Item = (String, &Value)> {
    table
        .as_object()
        .into_iter()
        .flatten()
        .map(|(name, entry)| (name.clone(), entry))
}

/// The contract, read once a process.
pub(crate) fn contract() -> &'static Ours {
    static CONTRACT: OnceLock<Ours> = OnceLock::new();
    CONTRACT.get_or_init(|| {
        let text = include_str!("../../../contracts/tests/fixtures/ai.localix.schema.json");
        let json: Value = serde_json::from_str(text).unwrap();
        Ours::new(json)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The contract's check is not vacuous: a usage list answer of the right shape passes and one
    /// of another fails; a harness picked by a malformed id fails under `_meta`; a method of ours
    /// the contract does not name fails.
    #[test]
    fn the_contract_tells_its_shapes_from_others() {
        let ours = contract();
        let sender = |method: &str| ours.sender(method);
        assert_eq!(sender("_ai.localix/files/list"), Some(Direction::ToDaemon));
        assert_eq!(
            sender("_ai.localix/access/ask"),
            Some(Direction::FromDaemon)
        );
        assert_eq!(
            sender("_ai.localix/files/changed"),
            Some(Direction::FromDaemon)
        );
        let usage = "_ai.localix/usage/list";
        let good = json!({ "usage": [] });
        assert_eq!(
            ours.mismatches(Direction::FromDaemon, "Response", usage, &good),
            Vec::<String>::new()
        );
        let flat = json!({ "usage": [{ "harness": "x" }] });
        assert_ne!(
            ours.mismatches(Direction::FromDaemon, "Response", usage, &flat),
            Vec::<String>::new()
        );
        let pick =
            |id: &str| json!({ "params": { "_meta": { "ai.localix/harness": { "id": id } } } });
        assert_eq!(ours.meta_mismatches(&pick("fake")), Vec::<String>::new());
        assert_ne!(
            ours.meta_mismatches(&pick("Not An Id")),
            Vec::<String>::new()
        );
        assert_ne!(
            ours.mismatches(
                Direction::ToDaemon,
                "Request",
                "_ai.localix/nothing",
                &json!({})
            ),
            Vec::<String>::new()
        );
    }
}
