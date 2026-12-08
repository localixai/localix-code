//! The call to the person's Chrome against a stand-in `serve`: its answer passed back as it came,
//! and each way it cannot be reached told apart.

use std::sync::Arc;

use serde_json::{Value, json};

use super::super::fake::{Fake, Script, answer};
use super::{BROWSER_CALL, Unreached};
use crate::terminal::daemon::{Client, Starter};

fn refusing(code: i64, data: Value) -> Script {
    Arc::new(move |message: &Value| {
        vec![json!({"jsonrpc": "2.0", "id": message["id"],
            "error": {"code": code, "message": "refused", "data": data}})]
    })
}

fn client(fake: &Fake) -> Client {
    let start: Starter = Arc::new(|| Err("no localixd".into()));
    Client::new(fake.socket.clone(), start)
}

#[test]
fn one_mcp_request_goes_as_the_method_and_its_result_comes_back_whole() {
    let fake = Fake::new(Arc::new(|message: &Value| {
        vec![answer(
            message,
            json!({"content": [{"type": "text", "text": "w2 opened"}]}),
        )]
    }));
    let said = client(&fake).browser_call("tools/call", &json!({"name": "window"}));
    assert_eq!(
        said,
        Ok(json!({"content": [{"type": "text", "text": "w2 opened"}]}))
    );
    let sent = fake.sent(BROWSER_CALL, 1);
    assert_eq!(
        sent[0]["params"],
        json!({"method": "tools/call", "params": {"name": "window"}})
    );
}

#[test]
fn no_extension_connected_is_no_browser() {
    let fake = Fake::new(refusing(-32000, json!({"reason": "no_browser"})));
    let said = client(&fake).browser_call("tools/call", &json!({}));
    assert_eq!(said, Err(Unreached::NoBrowser));
}

#[test]
fn a_daemon_without_the_method_is_too_old() {
    let fake = Fake::new(refusing(-32601, Value::Null));
    let said = client(&fake).browser_call("tools/call", &json!({}));
    assert_eq!(said, Err(Unreached::OldDaemon));
}

#[test]
fn another_refusal_says_its_words() {
    let fake = Fake::new(refusing(-32602, json!({"reason": "bad"})));
    let said = client(&fake).browser_call("tools/call", &json!({}));
    assert_eq!(said, Err(Unreached::Failed("refused".into())));
}

#[test]
fn no_daemon_at_all_is_a_failure_with_its_reason() {
    let fake = Fake::new(refusing(0, Value::Null));
    fake.stop();
    let start: Starter = Arc::new(|| Err("localixd is not installed".into()));
    let said = Client::new(fake.socket, start).browser_call("tools/call", &json!({}));
    assert_eq!(
        said,
        Err(Unreached::Failed("localixd is not installed".into()))
    );
}
