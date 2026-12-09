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
            _ => answer(message, json!({})),
        }]
    })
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
