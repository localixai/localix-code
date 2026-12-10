//! Tests of the stand-in's terminals as their calls are answered.

use std::sync::{Arc, Mutex, OnceLock};

use serde_json::{Value, json};

use super::{Held, Model};

fn model(most: usize) -> Arc<Model> {
    let held = Held {
        most,
        next: 1,
        open: Default::default(),
    };
    Arc::new(Model {
        held: Mutex::new(held),
        push: OnceLock::new(),
    })
}

fn call(model: &Arc<Model>, method: &str, params: &Value) -> Value {
    let message =
        json!({ "id": 1, "method": format!("_ai.localix/terminals/{method}"), "params": params });
    let nowhere: super::Reply = Arc::new(|_| {});
    model.answer(&message, &nowhere).remove(0)
}

#[test]
fn one_terminal_past_the_most_is_refused_as_the_daemon_refuses_it_until_one_closes() {
    let model = model(1);
    let opened = call(
        &model,
        "open",
        &json!({ "cwd": "/tmp", "source": { "kind": "shell", "command": "sleep 30" } }),
    );
    assert_eq!(opened["result"]["terminalId"], "f-1");
    let refused = call(&model, "open", &json!({ "cwd": "/tmp" }));
    assert_eq!(refused["error"]["code"], -32603);
    let reason = refused["error"]["data"]["reason"].as_str().unwrap();
    assert_eq!(reason, "at most 1 terminals are open at once: close one");
    call(&model, "close", &json!({ "terminalId": "f-1" }));
    let again = call(&model, "open", &json!({ "cwd": "/tmp" }));
    assert_eq!(again["result"]["terminalId"], "f-2");
}

#[test]
fn a_process_is_found_in_the_terminal_it_runs_in() {
    let model = model(4);
    call(&model, "open", &json!({ "cwd": "/tmp" }));
    call(
        &model,
        "open",
        &json!({ "cwd": "/tmp", "source": { "kind": "shell", "command": "sleep 30" } }),
    );
    let found = call(&model, "ofProcess", &json!({ "pid": 70_021 }));
    assert_eq!(found["result"]["terminalId"], "f-2");
    let none = call(&model, "ofProcess", &json!({ "pid": 4 }));
    assert_eq!(none["result"], json!({}));
}
