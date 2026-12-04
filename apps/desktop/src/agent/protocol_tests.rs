//! Tests of `protocol`.

use std::path::PathBuf;

use serde_json::{Value, json};

use super::*;

/// A toolbox of one tool, `echo`, that says what it was given and by whom, and fails when asked.
struct Echo;

impl Toolbox for Echo {
    fn instructions(&self) -> String {
        "Echo what you say.".into()
    }

    fn tools(&self) -> Vec<Tool> {
        vec![Tool {
            name: "echo",
            title: "Echo",
            description: "Says it back.".into(),
            input: json!({"type": "object"}),
            reads_only: true,
        }]
    }

    fn call(&self, grant: &Grant, _name: &str, args: &Value) -> Output {
        if args["fail"] == true {
            return Output::failed("asked to fail");
        }
        Output {
            text: format!("{} said {}", grant.chat, args["say"]),
            image: args["picture"]
                .as_bool()
                .map(|_| (vec![1, 2, 3], "image/jpeg".into())),
            failed: false,
        }
    }
}

fn grant() -> Grant {
    Grant {
        chat: "c1".into(),
        project: PathBuf::from("/p"),
    }
}

fn asked(message: &Value) -> Option<Value> {
    answer(&Echo, &grant(), message)
}

fn request(method: &str, params: &Value) -> Value {
    json!({"jsonrpc": "2.0", "id": 7, "method": method, "params": params})
}

#[test]
fn a_legacy_host_opens_and_is_told_the_instructions_the_toolbox_gives() {
    let said = asked(&request(
        "initialize",
        &json!({"protocolVersion": "2025-06-18"}),
    ))
    .unwrap();
    assert_eq!(said["id"], 7);
    assert_eq!(said["result"]["protocolVersion"], "2025-06-18");
    assert_eq!(said["result"]["instructions"], "Echo what you say.");
    assert_eq!(said["result"]["capabilities"], json!({"tools": {}}));
}

#[test]
fn a_notification_is_not_answered() {
    let note = json!({"jsonrpc": "2.0", "method": "notifications/initialized"});
    assert_eq!(asked(&note), None);
}

#[test]
fn the_tools_are_listed_with_hints_from_whether_they_change_anything() {
    let said = asked(&request("tools/list", &json!({}))).unwrap();
    let tool = &said["result"]["tools"][0];
    assert_eq!(tool["name"], "echo");
    assert_eq!(tool["inputSchema"], json!({"type": "object"}));
    assert_eq!(tool["annotations"]["readOnlyHint"], true);
    assert_eq!(tool["annotations"]["destructiveHint"], false);
    let paged = asked(&request("tools/list", &json!({"cursor": "2"}))).unwrap();
    assert_eq!(paged["error"]["code"], -32602);
}

#[test]
fn a_call_is_the_grant_holders_and_its_failure_is_a_result_the_model_reads() {
    let said = asked(&request(
        "tools/call",
        &json!({"name": "echo", "arguments": {"say": "hi"}}),
    ));
    let result = &said.unwrap()["result"];
    assert_eq!(result["content"][0]["text"], "c1 said \"hi\"");
    assert_eq!(result.get("isError"), None);
    let failed = asked(&request(
        "tools/call",
        &json!({"name": "echo", "arguments": {"fail": true}}),
    ));
    let result = &failed.unwrap()["result"];
    assert_eq!(result["isError"], true);
    assert_eq!(result["content"][0]["text"], "asked to fail");
}

#[test]
fn a_picture_is_image_content_in_base64() {
    let args = json!({"name": "echo", "arguments": {"say": "look", "picture": true}});
    let said = asked(&request("tools/call", &args)).unwrap();
    let image = &said["result"]["content"][1];
    assert_eq!(image["type"], "image");
    assert_eq!(image["data"], "AQID");
    assert_eq!(image["mimeType"], "image/jpeg");
}

#[test]
fn an_unknown_tool_method_or_shape_is_refused_as_the_protocol_says() {
    let unknown = asked(&request("tools/call", &json!({"name": "other"}))).unwrap();
    assert_eq!(unknown["error"]["code"], -32602);
    let args = asked(&request(
        "tools/call",
        &json!({"name": "echo", "arguments": [1]}),
    ))
    .unwrap();
    assert_eq!(args["error"]["code"], -32602);
    let method = asked(&request("resources/list", &json!({}))).unwrap();
    assert_eq!(method["error"]["code"], -32601);
    let shape = asked(&json!([1, 2])).unwrap();
    assert_eq!(shape["error"]["code"], -32600);
    assert_eq!(shape["id"], Value::Null);
}

#[test]
fn a_modern_request_is_served_alone_and_says_it_is_complete() {
    let meta = json!({
        "io.modelcontextprotocol/protocolVersion": era::MODERN,
        "io.modelcontextprotocol/clientCapabilities": {},
    });
    let found = asked(&request("server/discover", &json!({"_meta": meta}))).unwrap();
    assert_eq!(found["result"]["instructions"], "Echo what you say.");
    let listed = asked(&request("tools/list", &json!({"_meta": meta}))).unwrap();
    assert_eq!(listed["result"]["resultType"], "complete");
    let args = json!({"_meta": meta, "name": "echo", "arguments": {"say": 1}});
    let called = asked(&request("tools/call", &args)).unwrap();
    assert_eq!(called["result"]["resultType"], "complete");
}
