//! The wire held to the daemon's schema: the generated types are of the schema as it is now, the
//! methods are named as it names them, and its messages read as it writes them.

use std::collections::BTreeSet;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};

use super::{
    ATTACH, CLOSE, COPY, EXITED, FIND, FRAME, INPUT, Incoming, LINK_AT, OPEN, PREFS_CHANGED,
    PREFS_GET, PREFS_SET, RESIZE, SCROLL, SCROLL_TO, SELECT, greeted, read,
};

/// Each method by the schema's type that carries it (its `x-method`).
const METHODS: [(&str, &str); 16] = [
    ("TerminalsOpenParams", OPEN),
    ("TerminalsAttachParams", ATTACH),
    ("TerminalsInputParams", INPUT),
    ("TerminalsResizeParams", RESIZE),
    ("TerminalsScrollParams", SCROLL),
    ("TerminalsCloseParams", CLOSE),
    ("TerminalsScrollToParams", SCROLL_TO),
    ("TerminalsSelectParams", SELECT),
    ("TerminalsCopyParams", COPY),
    ("TerminalsFindParams", FIND),
    ("TerminalsLinkAtParams", LINK_AT),
    ("TerminalsFrameNotification", FRAME),
    ("TerminalsExitedNotification", EXITED),
    ("PrefsGetResult", PREFS_GET),
    ("PrefsSetParams", PREFS_SET),
    ("PrefsChangedNotification", PREFS_CHANGED),
];

fn at(path: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join(path)
}

fn json_at(path: &str) -> Value {
    serde_json::from_str(&std::fs::read_to_string(at(path)).unwrap()).unwrap()
}

fn schema() -> Value {
    json_at("../../localixd/crates/contracts/tests/fixtures/ai.localix.schema.json")
}

/// `value` as JSON with every object's keys in order, so the same schema reads the same.
fn canonical(value: &Value, out: &mut String) {
    match value {
        Value::Object(map) => {
            out.push('{');
            let keys: BTreeSet<&String> = map.keys().collect();
            for (n, key) in keys.into_iter().enumerate() {
                if n > 0 {
                    out.push(',');
                }
                let _ = write!(out, "{}:", Value::String(key.clone()));
                canonical(&map[key], out);
            }
            out.push('}');
        }
        Value::Array(items) => {
            out.push('[');
            for (n, item) in items.iter().enumerate() {
                if n > 0 {
                    out.push(',');
                }
                canonical(item, out);
            }
            out.push(']');
        }
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => {
            out.push_str(&value.to_string());
        }
    }
}

/// Every `$defs` name `value` refers to.
fn refs(value: &Value, into: &mut Vec<String>) {
    match value {
        Value::Object(map) => {
            let named = map.get("$ref").and_then(Value::as_str);
            if let Some((_, name)) = named.and_then(|at| at.split_once("#/$defs/")) {
                into.push(name.to_owned());
            }
            map.values().for_each(|value| refs(value, into));
        }
        Value::Array(items) => items.iter().for_each(|value| refs(value, into)),
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => {}
    }
}

fn sha256(text: &[u8]) -> String {
    Sha256::digest(text)
        .iter()
        .fold(String::new(), |mut hex, byte| {
            let _ = write!(hex, "{byte:02x}");
            hex
        })
}

/// The digest of what the types are generated from: the selection, and every schema of the
/// daemon's it reaches; then the digest of the generated file itself.
fn digest() -> String {
    let selection = json_at("generated/terminals.openapi.json");
    let defs = schema()["$defs"].clone();
    let mut wanted = vec![];
    refs(&selection, &mut wanted);
    let mut seen = BTreeSet::new();
    while let Some(name) = wanted.pop() {
        if seen.insert(name.clone()) {
            refs(&defs[&name], &mut wanted);
        }
    }
    let mut text = String::new();
    canonical(&selection, &mut text);
    for name in &seen {
        let _ = write!(text, "\n{name}=");
        canonical(&defs[name], &mut text);
    }
    let types = std::fs::read(at("generated/terminals.rs")).unwrap();
    format!(
        "schema {}\ntypes {}\n",
        sha256(text.as_bytes()),
        sha256(&types)
    )
}

#[test]
fn the_generated_types_are_the_schemas() {
    let path = at("generated/terminals.digest");
    let now = digest();
    if std::env::var_os("LOCALIX_CODE_WRITE_DIGEST").is_some() {
        std::fs::write(&path, &now).unwrap();
        return;
    }
    let kept = std::fs::read_to_string(&path).unwrap_or_default();
    assert_eq!(
        kept, now,
        "localixd's terminal schemas or generated/terminals.rs changed since the types were \
         generated: run apps/desktop/scripts/gen-terminals.sh"
    );
}

#[test]
fn each_method_is_named_as_the_schema_names_it() {
    let schema = schema();
    for (shape, method) in METHODS {
        assert_eq!(schema["$defs"][shape]["x-method"], method, "{shape}");
    }
}

#[test]
fn an_error_keeps_its_code_and_the_reason_its_data_names() {
    let error = read(
        r#"{"jsonrpc":"2.0","id":6,"error":{"code":-32000,"message":"none","data":{"reason":"no_browser"}}}"#,
    );
    let Incoming::Answer {
        id: 6,
        said: Err(refused),
    } = error
    else {
        panic!("not an error");
    };
    assert_eq!(refused.code, Some(-32000));
    assert_eq!(refused.reason.as_deref(), Some("no_browser"));
    assert_eq!(refused.message, "none");
}

#[test]
fn an_answer_an_error_a_frame_and_an_exit_read_as_they_are() {
    let answer = read(r#"{"jsonrpc":"2.0","id":4,"result":{"terminalId":"t-1"}}"#);
    assert!(
        matches!(answer, Incoming::Answer { id: 4, said: Ok(ref v) } if v["terminalId"] == "t-1")
    );
    let error = read(r#"{"jsonrpc":"2.0","id":5,"error":{"code":-32003,"message":"no"}}"#);
    assert!(matches!(error, Incoming::Answer { id: 5, said: Err(ref why) } if why.message == "no"));
    let frame = json!({"jsonrpc": "2.0", "method": FRAME, "params": {
        "terminalId": "t-1", "cols": 4, "rows": 1, "full": true, "styles": [],
        "lines": [{"id": 9, "y": 0, "spans": [{"x": 0, "text": "ok"}]}],
        "alternate": false, "scroll": {"total": 1, "offset": 0, "len": 1}}});
    let Incoming::Frame(frame) = read(&frame.to_string()) else {
        panic!("not a frame");
    };
    assert_eq!(frame.lines[0].spans[0].text, "ok");
    let exited =
        json!({"jsonrpc": "2.0", "method": EXITED, "params": {"terminalId": "t-1", "code": 3}});
    assert!(matches!(read(&exited.to_string()), Incoming::Exited(ref e) if e.terminal_id == "t-1"));
    assert!(matches!(read("not json"), Incoming::Other));
    assert!(matches!(
        read(r#"{"jsonrpc":"2.0","method":"_ai.localix/usage/changed"}"#),
        Incoming::Other
    ));
}

#[test]
fn the_daemon_is_spoken_to_only_in_acp_2_with_the_extension() {
    let answer = |version: u64, protocol: Option<u64>| json!({"protocolVersion": version, "capabilities": {"_meta": {"ai.localix/protocol": protocol}}});
    assert_eq!(greeted(&answer(2, Some(super::PROTOCOL))), None);
    assert_eq!(greeted(&answer(2, Some(super::PROTOCOL + 1))), None);
    assert!(greeted(&answer(1, Some(super::PROTOCOL))).is_some());
    assert!(greeted(&answer(2, None)).is_some());
}

#[test]
fn a_change_of_the_settings_reads_as_every_setting_now() {
    let changed = read(
        r#"{"jsonrpc":"2.0","method":"_ai.localix/prefs/changed","params":{"prefs":{"desktop.command-notice":"off","chat.enter-sends":true}}}"#,
    );
    let Incoming::Prefs(changed) = changed else {
        panic!("{changed:?}");
    };
    assert_eq!(changed.prefs.extra["desktop.command-notice"], json!("off"));
    assert_eq!(changed.prefs.extra["chat.enter-sends"], json!(true));
}
