//! Forward compatibility, held to the schema (D3, ACP v2 "Enum and tagged-union variants"): a
//! value a newer daemon adds must not break a released client, and what a client sends stays
//! closed ("forward compatibility does not make request parameters permissive"). SDK 0.6.1
//! refused a whole `initialize` answer for one new capability; these fail before that ships.
//!
//! - Every string enum and tagged union a client receives has the `other` fallback, or is on
//!   [`CLOSED`] with its schema description saying why. An enum added closed by mistake fails.
//! - No shape with an enum is both received and sent: it would be open in params or closed in
//!   answers. What a client sends has no fallback.
//! - At every open place of every shape a client receives, a daemon answer carrying
//!   [`FUTURE`](super::sites::FUTURE) (an object of another kind, for a union) is taken by the
//!   schema and read by the Rust type, which writes it back as it came. `sdk/tests/forward.test.ts`
//!   holds the SDK's generated decoders to the same walk.

use std::collections::BTreeMap;

use localixd_contracts::ext::contract::{self, Visit};
use localixd_contracts::ext::methods::{Call, Shape};
use localixd_contracts::ext::notifications::Notify;
use localixd_contracts::meta::MetaKey;
use serde_json::Value;

use super::check::{compiled, def_named, keeps, schema_doc};
use super::sample::{Rng, valid};
use super::sites::{Site, Step, sides, sites};

/// The string enums and tagged unions a client receives that stay closed: (shape, place, why).
/// A value that changes what a client must do and has no safe fallback may be closed (ACP keeps
/// four so), and its schema description then starts `Closed:` with the reason. None is today:
/// each one a client receives is shown as it came or read as the field's description says.
const CLOSED: &[(&str, &str, &str)] = &[];

/// Seeds tried for a value of a shape that has the place (an optional field there, an array or
/// map not empty).
const SEEDS: u64 = 200;

#[test]
fn every_received_enum_is_open_or_closed_for_a_reason() {
    let doc = schema_doc();
    let (received, _) = sides(&doc);
    let all: Vec<Site> = received.iter().flat_map(|def| sites(&doc, def)).collect();
    let listed = |site: &Site| {
        CLOSED
            .iter()
            .any(|(def, at, _)| *def == site.def && *at == site.pointer())
    };
    let wrong: Vec<String> = all
        .iter()
        .filter(|site| !site.open && (!listed(site) || !site.description.starts_with("Closed:")))
        .map(|site| format!("{}{}", site.def, site.pointer()))
        .collect();
    assert!(
        wrong.is_empty(),
        "closed with no reason, give each the `other` fallback: {wrong:#?}"
    );
    for (def, at, _) in CLOSED {
        let named = all
            .iter()
            .any(|site| site.def == *def && site.pointer() == *at && !site.open);
        assert!(
            named,
            "CLOSED names {def}{at}, which is no closed place a client receives"
        );
    }
    let open = all.iter().filter(|site| site.open).count();
    assert!(open >= 20, "{open} open places: the walk is not vacuous");
}

#[test]
fn no_shape_with_an_enum_is_both_received_and_sent_and_what_is_sent_is_closed() {
    let doc = schema_doc();
    let (received, sent) = sides(&doc);
    for def in &sent {
        let found = sites(&doc, def);
        assert!(
            found.is_empty() || !received.contains(def),
            "{def} holds an enum and is both received and sent: give each side a shape"
        );
        let open: Vec<String> = found.iter().filter(|s| s.open).map(Site::pointer).collect();
        assert!(
            open.is_empty(),
            "{def} is sent by a client and open at {open:?}: keep it closed"
        );
    }
}

#[test]
fn a_newer_daemons_values_are_read_at_every_open_place() {
    let doc = schema_doc();
    let mut readers = Readers {
        doc: doc.clone(),
        read: BTreeMap::new(),
    };
    contract::visit(&mut readers);
    let (received, _) = sides(&doc);
    let mut failures = Vec::new();
    for def in &received {
        for site in sites(&doc, def).iter().filter(|site| site.open) {
            let read = readers
                .read
                .get(def.as_str())
                .unwrap_or_else(|| panic!("{def}: no Rust type"));
            if let Err(why) = newer_read(&doc, site, *read) {
                failures.push(format!("{def}{}: {why}", site.pointer()));
            }
        }
    }
    assert!(failures.is_empty(), "{failures:#?}");
}

/// A value of the site's shape with the future value at its place, taken by the schema and read
/// back the same by Rust.
fn newer_read(doc: &Value, site: &Site, read: Read) -> Result<(), String> {
    let schema = compiled(doc, &site.def);
    let node = serde_json::json!({ "$ref": format!("#/$defs/{}", site.def) });
    let placed = (0..SEEDS).find_map(|seed| {
        let mut value = valid(doc, &node, &mut Rng::new(seed));
        (place(&mut value, &site.at, &site.future) > 0).then_some(value)
    });
    let value = placed.ok_or_else(|| format!("no seed of {SEEDS} has the place"))?;
    if !schema.matches(&value) {
        return Err(format!(
            "the schema refuses {value}: {:?}",
            schema.mismatches(&value)
        ));
    }
    let written = read(&value).map_err(|error| format!("Rust refuses {value}: {error}"))?;
    if !keeps(&written, &value) {
        return Err(format!("{value} is written back as {written}"));
    }
    Ok(())
}

/// Puts `future` at every place `at` names in `value`; answers how many it put.
fn place(value: &mut Value, at: &[Step], future: &Value) -> usize {
    let Some((step, rest)) = at.split_first() else {
        *value = future.clone();
        return 1;
    };
    match (step, value) {
        (Step::Field(name), Value::Object(fields)) => fields
            .get_mut(name)
            .map_or(0, |inner| place(inner, rest, future)),
        (Step::Item, Value::Array(items)) => items
            .iter_mut()
            .map(|inner| place(inner, rest, future))
            .sum(),
        (Step::Value, Value::Object(fields)) => fields
            .values_mut()
            .map(|inner| place(inner, rest, future))
            .sum(),
        (Step::Key, Value::Object(fields)) => {
            let Some(any) = fields.values().next().cloned() else {
                return 0;
            };
            let key = future
                .as_str()
                .unwrap_or_else(|| panic!("a key is a string: {future}"));
            fields.insert(key.to_owned(), any);
            1
        }
        _ => 0,
    }
}

/// Parses a value as a shape's Rust type and writes it back.
type Read = fn(&Value) -> Result<Value, String>;

fn read_as<T: Shape>(value: &Value) -> Result<Value, String> {
    let parsed: T = serde_json::from_value(value.clone()).map_err(|error| error.to_string())?;
    serde_json::to_value(&parsed).map_err(|error| error.to_string())
}

/// Every shape of the schema with the Rust type that reads it, by [`contract::visit`].
struct Readers {
    doc: Value,
    read: BTreeMap<String, Read>,
}

impl Readers {
    fn entry(&mut self, side: &str, name: &str, part: &str, read: Read) {
        let def = def_named(&self.doc["x-methods"][side][name][part]);
        self.read.insert(def, read);
    }
}

impl Visit for Readers {
    fn method<M: Call>(&mut self) {
        self.entry("agent", M::NAME, "request", read_as::<M::Params>);
        self.entry("agent", M::NAME, "result", read_as::<M::Result>);
    }

    fn client_method<M: Call>(&mut self) {
        self.entry("client", M::NAME, "request", read_as::<M::Params>);
        self.entry("client", M::NAME, "result", read_as::<M::Result>);
    }

    fn notification<N: Notify>(&mut self) {
        self.entry("client", N::NAME, "notification", read_as::<N::Params>);
    }

    fn meta<T: Shape>(&mut self, _: MetaKey, def: &'static str) {
        self.read.insert(def.to_owned(), read_as::<T>);
    }

    fn shape<T: Shape>(&mut self, def: &'static str) {
        self.read.insert(def.to_owned(), read_as::<T>);
    }

    fn error<T: Shape>(&mut self, _: i32, def: &'static str) {
        self.read.insert(def.to_owned(), read_as::<T>);
    }
}
