//! The SDK held to the daemon's own source (AGENTS.md D3): the number of its protocol, its version,
//! and the greeting.
#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    clippy::needless_pass_by_value,
    reason = "test code: a broken fixture is the test's failure"
)]

use localixd_sdk::handshake::{
    LOCALIX_PROTOCOL, OLDEST_DAEMON_PROTOCOL, Speaker, Unfit, hello, judge,
};
use localixd_sdk::protocol::types::{ClientCapabilities, Implementation, InitializeResponse};
use serde_json::{Value, json};

fn source(name: &str) -> String {
    let path = format!("{}/../{name}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path}: {e}"))
}

#[test]
fn the_protocols_number_is_the_daemons() {
    let meta = source("crates/contracts/src/meta.rs");
    let line = format!("pub const LOCALIX_PROTOCOL: u32 = {LOCALIX_PROTOCOL};");
    assert!(meta.contains(&line), "the daemon's number is another");
    // As the TypeScript SDK works with the same daemons.
    let handshake = source("sdk/src/handshake.ts");
    for (name, number) in [
        ("LOCALIX_PROTOCOL", LOCALIX_PROTOCOL),
        ("OLDEST_DAEMON_PROTOCOL", OLDEST_DAEMON_PROTOCOL),
    ] {
        let line = format!("export const {name} = {number}\n");
        assert!(handshake.contains(&line), "{line}");
    }
}

#[test]
fn the_version_is_the_daemons() {
    let version = format!("\nversion = \"{}\"\n", env!("CARGO_PKG_VERSION"));
    assert!(
        source("Cargo.toml").contains(&version),
        "raise it with the daemon's"
    );
}

#[test]
fn a_client_says_what_it_can_do_and_the_extensions_number() {
    let mut can = ClientCapabilities::new();
    can.meta = Some(Some([("mine".to_owned(), json!(1))].into()));
    let hello = hello(Implementation::new("a".to_owned(), "1".to_owned()), can);
    let hello = serde_json::to_value(&hello).unwrap();
    let meta = json!({"mine": 1, "ai.localix/protocol": LOCALIX_PROTOCOL});
    assert_eq!(hello["protocolVersion"], json!(2));
    assert_eq!(hello["capabilities"]["_meta"], meta);
}

/// The judgement of an answer whose parts are these.
fn judged(version: u32, number: Value, daemon: Value) -> Result<Speaker, Unfit> {
    let mut answer = json!({"protocolVersion": version, "info": {"name": "d", "version": "1"},
        "capabilities": {"_meta": {}}, "_meta": {}});
    if !number.is_null() {
        answer["capabilities"]["_meta"]["ai.localix/protocol"] = number;
    }
    if !daemon.is_null() {
        answer["_meta"]["ai.localix/daemon"] = daemon;
    }
    let answer: InitializeResponse = serde_json::from_value(answer).unwrap();
    judge(&answer)
}

#[test]
fn an_answer_is_judged_before_anything_else_is_asked() {
    let daemon = json!({"version": "0.16.0", "protocol": 7, "harnesses": []});
    let fits = judged(2, json!(7), daemon.clone());
    assert!(matches!(fits, Ok(Speaker::Localixd(said)) if said.version == "0.16.0"));
    assert_eq!(judged(2, Value::Null, Value::Null), Ok(Speaker::Acp));
    assert_eq!(
        judged(1, json!(7), daemon.clone()),
        Err(Unfit::Version(1.into()))
    );
    let said = |number: u32, daemon: &Value| {
        judged(2, json!(number), daemon.clone())
            .unwrap_err()
            .to_string()
    };
    let old = said(6, &daemon);
    assert_eq!(
        old,
        "localixd 0.16.0 speaks protocol 6, and this program 7: update localixd"
    );
    assert!(said(8, &Value::Null).ends_with("update this program"));
    assert!(said(7, &Value::Null).contains("ai.localix/daemon"));
    assert!(said(7, &json!({"version": 1})).contains("ai.localix/daemon"));
}
