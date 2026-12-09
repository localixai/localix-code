//! The tree's file calls against a stand-in `serve`: each asks localixd the method and params of
//! the contract (a new file is a write that must find nothing there, a delete goes to the trash),
//! and each refusal the daemon answers is told as what the person did not get.

use std::sync::{Arc, Mutex};

use serde_json::{Value, json};

use super::FileRefused;
use crate::terminal::daemon::fake::{Fake, Script, answer};
use crate::terminal::daemon::{Client, Starter};

fn never() -> Starter {
    Arc::new(|| Err("no localixd to start".into()))
}

/// A serve that keeps what it was asked and answers each call by its path: `taken` exists,
/// `gone` is missing, `out` leads outside, `far` the system refuses, anything else is done.
fn answering(asked: &Arc<Mutex<Vec<Value>>>) -> Script {
    let asked = Arc::clone(asked);
    Arc::new(move |message: &Value| {
        asked.lock().unwrap().push(message.clone());
        let params = &message["params"];
        let path = (params["path"].as_str())
            .or_else(|| params["to"].as_str())
            .unwrap_or_default();
        let error = |code: i64, data: Value| {
            json!({ "jsonrpc": "2.0", "id": message["id"],
                "error": { "code": code, "message": "refused", "data": data } })
        };
        vec![match path {
            "taken" => error(-32602, json!({ "kind": "exists", "path": "taken" })),
            "made" => error(-32010, json!({})),
            "gone" => error(-32002, json!({})),
            "out" => error(-32602, json!({ "kind": "outside", "path": "out" })),
            "far" => error(-32603, json!({})),
            _ => answer(message, done(message)),
        }]
    })
}

/// What localixd answers a call done: a listing, a file read, a write's new version, `{}`.
fn done(message: &Value) -> Value {
    match message["method"].as_str() {
        Some("_ai.localix/files/list") => json!({ "entries": [
            { "name": "src", "kind": "directory", "size": 0, "modified": 0 },
            { "name": "lib", "kind": "symlink", "size": 0, "modified": 0, "target": "directory" },
        ], "truncated": true, "more": 2 }),
        Some("_ai.localix/files/read") => json!({ "size": 3, "modified": 0, "hash": "h1",
            "text": "fn\n", "binary": false, "tooLarge": false }),
        Some("_ai.localix/files/write") => json!({ "hash": "h2", "size": 3 }),
        _ => json!({}),
    }
}

#[test]
fn a_listing_a_read_and_a_write_over_the_version_read() {
    let asked = Arc::new(Mutex::new(Vec::new()));
    let fake = Fake::new(answering(&asked));
    let client = Client::new(fake.socket.clone(), never());
    let listed = client.list("/w/shop", "").unwrap();
    assert_eq!(listed.entries.len(), 2);
    assert_eq!(listed.more.and_then(|more| more.as_i64()), Some(2));
    let read = client.read("/w/shop", "src/a.rs").unwrap();
    assert_eq!(
        (read.hash.as_str(), read.text.as_deref()),
        ("h1", Some("fn\n"))
    );
    let written = client
        .write("/w/shop", "src/a.rs", "fn\n", Some("h1"))
        .unwrap();
    assert_eq!(written, "h2");
    let asked = asked.lock().unwrap();
    let write = asked
        .iter()
        .find(|m| m["method"] == "_ai.localix/files/write")
        .unwrap();
    assert_eq!(
        write["params"],
        json!({ "root": "/w/shop", "path": "src/a.rs", "text": "fn\n", "base": "h1" })
    );
    drop(fake);
}

#[test]
fn each_call_is_the_contracts_and_a_delete_goes_to_the_trash() {
    let asked = Arc::new(Mutex::new(Vec::new()));
    let fake = Fake::new(answering(&asked));
    let client = Client::new(fake.socket.clone(), never());
    client.make_file("/w/shop", "src/a.rs").unwrap();
    client.make_folder("/w/shop", "src/util").unwrap();
    client
        .move_entry("/w/shop", "src/a.rs", "src/b.rs")
        .unwrap();
    client.trash_entry("/w/shop", "src/b.rs").unwrap();
    let asked = asked.lock().unwrap();
    let calls: Vec<(&str, &Value)> = (asked.iter())
        .filter(|message| message["method"] != "initialize")
        .map(|message| (message["method"].as_str().unwrap(), &message["params"]))
        .collect();
    assert_eq!(calls.len(), 4);
    assert_eq!(calls[0].0, "_ai.localix/files/write");
    assert_eq!(
        *calls[0].1,
        json!({ "root": "/w/shop", "path": "src/a.rs", "text": "", "base": null })
    );
    assert_eq!(calls[1].0, "_ai.localix/files/mkdir");
    assert_eq!(calls[2].0, "_ai.localix/files/rename");
    assert_eq!(
        *calls[2].1,
        json!({ "root": "/w/shop", "from": "src/a.rs", "to": "src/b.rs" })
    );
    assert_eq!(calls[3].0, "_ai.localix/files/delete");
    assert_eq!(
        *calls[3].1,
        json!({ "root": "/w/shop", "path": "src/b.rs", "trash": true })
    );
    drop(fake);
}

#[test]
fn a_refusal_is_told_as_what_the_person_did_not_get() {
    let fake = Fake::new(answering(&Arc::new(Mutex::new(Vec::new()))));
    let client = Client::new(fake.socket.clone(), never());
    assert_eq!(client.make_folder("/w", "taken"), Err(FileRefused::Taken));
    assert_eq!(client.make_file("/w", "made"), Err(FileRefused::Taken));
    assert_eq!(client.trash_entry("/w", "gone"), Err(FileRefused::Gone));
    assert_eq!(
        client.move_entry("/w", "a", "out"),
        Err(FileRefused::Outside)
    );
    assert_eq!(
        client.trash_entry("/w", "far"),
        Err(FileRefused::Failed("refused".into()))
    );
    drop(fake);
}
