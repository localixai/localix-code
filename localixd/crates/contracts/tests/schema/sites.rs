//! Where in the schema a value can be one a newer daemon added: every string enum and tagged union
//! of every shape, open (ACP's `other` fallback, titled `other`) or closed, with the place in a
//! value it stands at; and which shapes a client receives and which it sends, by what names them
//! (`x-methods`, `x-errors`, `x-meta`). The module doc of `forward.rs` says what is held to it.

use std::collections::BTreeSet;

use serde_json::{Value, json};

/// One step from a value to the place of a site in it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Step {
    /// An object's field.
    Field(String),
    /// Each item of an array.
    Item,
    /// Each value of a map (`additionalProperties`).
    Value,
    /// The keys of a map (`propertyNames`).
    Key,
}

/// A string enum or a tagged union of a shape.
#[derive(Debug, Clone)]
pub(crate) struct Site {
    /// The shape.
    pub(crate) def: String,
    /// Where it stands in a value of the shape.
    pub(crate) at: Vec<Step>,
    /// Whether it has the `other` fallback.
    pub(crate) open: bool,
    /// A value a newer daemon could send there: a string, or an object of another kind.
    pub(crate) future: Value,
    /// Its description (where a closed one says why it is).
    pub(crate) description: String,
}

impl Site {
    /// The place as a JSON Pointer, `*` for any item, value or key.
    pub(crate) fn pointer(&self) -> String {
        self.at
            .iter()
            .map(|step| match step {
                Step::Field(name) => format!("/{name}"),
                Step::Item | Step::Value => "/*".to_owned(),
                Step::Key => "/<key>".to_owned(),
            })
            .collect()
    }
}

/// The value a newer daemon is made to send.
pub(crate) const FUTURE: &str = "future-value";

fn alternatives(node: &Value) -> &[Value] {
    let alternatives = node.get("anyOf").or_else(|| node.get("oneOf"));
    alternatives
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

fn is_other(alternative: &Value) -> bool {
    alternative.get("title").and_then(Value::as_str) == Some("other")
}

/// The tag of a union whose every alternative but `other` is an object naming its kind by a
/// `const` field, and that field's name.
fn tag_of(node: &Value) -> Option<String> {
    let known: Vec<&Value> = alternatives(node).iter().filter(|a| !is_other(a)).collect();
    let tag = known.first()?["properties"]
        .as_object()?
        .iter()
        .find_map(|(name, field)| {
            field
                .get("const")
                .filter(|c| c.is_string())
                .map(|_| name.clone())
        })?;
    let all = known
        .iter()
        .all(|a| a["properties"][&tag]["const"].is_string());
    all.then_some(tag)
}

/// Whether `node` is a string enum (`enum`, or alternatives of string `const`s) and whether open.
fn string_enum(node: &Value) -> Option<bool> {
    if node
        .get("enum")
        .and_then(Value::as_array)
        .is_some_and(|values| values.iter().all(Value::is_string))
    {
        return Some(false);
    }
    let alternatives = alternatives(node);
    let (others, known): (Vec<&Value>, Vec<&Value>) =
        alternatives.iter().partition(|a| is_other(a));
    let strings = !known.is_empty() && known.iter().all(|a| a["const"].is_string());
    let fallback = others.iter().all(|a| a["type"] == "string");
    (strings && fallback).then_some(!others.is_empty())
}

/// Every site of the shape `def`, its references not followed (each shape is walked on its own).
pub(crate) fn sites(doc: &Value, def: &str) -> Vec<Site> {
    let mut found = Vec::new();
    walk(def, &doc["$defs"][def], &mut Vec::new(), &mut found);
    found
}

fn walk(def: &str, node: &Value, at: &mut Vec<Step>, found: &mut Vec<Site>) {
    let site = |open: bool, future: Value| Site {
        def: def.to_owned(),
        at: at.clone(),
        open,
        future,
        description: node["description"].as_str().unwrap_or_default().to_owned(),
    };
    if let Some(open) = string_enum(node) {
        return found.push(site(open, json!(FUTURE)));
    }
    if let Some(tag) = tag_of(node) {
        let open = alternatives(node).iter().any(is_other);
        found.push(site(open, json!({ tag: FUTURE, "zzFuture": 1 })));
    }
    let mut step = |step: Step, inner: &Value, found: &mut Vec<Site>| {
        at.push(step);
        walk(def, inner, at, found);
        at.pop();
    };
    if let Some(fields) = node["properties"].as_object() {
        for (name, field) in fields {
            step(Step::Field(name.clone()), field, found);
        }
    }
    if node["items"].is_object() {
        step(Step::Item, &node["items"], found);
    }
    if node["additionalProperties"].is_object() {
        step(Step::Value, &node["additionalProperties"], found);
    }
    if node["propertyNames"].is_object() {
        step(Step::Key, &node["propertyNames"], found);
    }
    for alternative in alternatives(node) {
        if !is_other(alternative) {
            walk(def, alternative, at, found);
        }
    }
}

/// Whether a type an `x-meta` place names is one a client sends: a request of ACP's, or the
/// capabilities of its `initialize`.
fn sent_by_a_client(name: &str) -> bool {
    name.ends_with("Request") || name == "ClientCapabilities"
}

/// The shapes a client receives and those it sends, each with every shape it refers to.
pub(crate) fn sides(doc: &Value) -> (BTreeSet<String>, BTreeSet<String>) {
    let named = |reference: &Value| {
        reference
            .as_str()
            .unwrap()
            .trim_start_matches("#/$defs/")
            .to_owned()
    };
    let (mut received, mut sent) = (Vec::new(), Vec::new());
    for entry in doc["x-methods"]["agent"].as_object().unwrap().values() {
        sent.push(named(&entry["request"]));
        received.push(named(&entry["result"]));
    }
    for entry in doc["x-methods"]["client"].as_object().unwrap().values() {
        if entry.get("request").is_some() {
            received.push(named(&entry["request"]));
            sent.push(named(&entry["result"]));
        } else {
            received.push(named(&entry["notification"]));
        }
    }
    for entry in doc["x-errors"].as_object().unwrap().values() {
        received.push(named(&entry["data"]["$ref"]));
    }
    for places in doc["x-meta"].as_object().unwrap().values() {
        for place in places.as_array().unwrap() {
            let carriers = place["in"].as_array().unwrap();
            let side = if carriers
                .iter()
                .filter_map(Value::as_str)
                .all(sent_by_a_client)
            {
                &mut sent
            } else {
                &mut received
            };
            side.push(named(&place["schema"]["$ref"]));
        }
    }
    (reach(doc, received), reach(doc, sent))
}

/// `roots` and every shape they refer to, at any depth.
fn reach(doc: &Value, roots: Vec<String>) -> BTreeSet<String> {
    let mut seen = BTreeSet::new();
    let mut left = roots;
    while let Some(def) = left.pop() {
        if seen.insert(def.clone()) {
            refs(&doc["$defs"][&def], &mut left);
        }
    }
    seen
}

fn refs(node: &Value, into: &mut Vec<String>) {
    match node {
        Value::Object(fields) => {
            if let Some(Value::String(target)) = fields.get("$ref") {
                into.push(target.trim_start_matches("#/$defs/").to_owned());
            }
            fields.values().for_each(|inner| refs(inner, into));
        }
        Value::Array(items) => items.iter().for_each(|inner| refs(inner, into)),
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => {}
    }
}
