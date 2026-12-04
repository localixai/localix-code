//! The app's `window` tool against the contract every host shares: its shared fields are the
//! contract's own, its actions and kinds are of the contract's vocabulary, and its wait is the
//! contract's.

use serde_json::Value;

use super::contract;

fn names(value: &Value) -> Vec<&str> {
    (value.as_array().into_iter().flatten())
        .filter_map(Value::as_str)
        .collect()
}

#[test]
fn the_contract_is_read() {
    assert_eq!(contract()["name"], "window");
    assert!(!super::listing("window").is_empty());
    assert!(!super::listing("nothing_open").is_empty());
}

#[test]
fn the_apps_schema_holds_the_shared_fields_as_the_contract_says_them() {
    let schema = crate::desk::schema();
    let shared = contract()["fields"]
        .as_object()
        .expect("the contract's fields");
    for (name, field) in shared {
        let mine = &schema["properties"][name];
        assert_eq!(mine["description"], field["description"], "{name}");
        assert_eq!(mine["type"], field["type"], "{name}");
    }
    let vocabulary = names(&contract()["actions"]);
    for action in names(&schema["properties"]["action"]["enum"]) {
        assert!(
            vocabulary.contains(&action),
            "{action} is not in the contract"
        );
    }
    let kinds = names(&contract()["kinds"]);
    for kind in names(&schema["properties"]["kind"]["enum"]) {
        assert!(kinds.contains(&kind), "{kind} is not in the contract");
    }
}

#[test]
fn the_longest_wait_is_the_contracts() {
    let most = contract()["fields"]["yield_ms"]["maximum"].as_u64();
    assert_eq!(most, Some(super::super::MAX_YIELD_MS));
}
