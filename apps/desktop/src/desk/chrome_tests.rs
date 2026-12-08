//! What Chrome answers, as the agent reads it: the MCP result's text and picture, its error, and
//! each way Chrome is not reached in words that say what to do; and the `window` tool's calls on
//! a page made as Chrome's, one each.

use std::sync::{Arc, Mutex};

use base64::Engine as _;
use serde_json::{Value, json};

use super::{answered, spoken, web_address};
use crate::terminal::daemon::Unreached;

/// The head of a JPEG two by three pixels: its start, then a frame's size.
fn jpeg() -> Vec<u8> {
    vec![
        0xFF, 0xD8, 0xFF, 0xC0, 0x00, 0x11, 0x08, 0x00, 0x03, 0x00, 0x02, 0x03, 0x01, 0x22, 0x00,
    ]
}

#[test]
fn the_texts_are_the_report_and_a_jpeg_the_picture_with_its_size() {
    let data = base64::engine::general_purpose::STANDARD.encode(jpeg());
    let result = json!({"content": [
        {"type": "text", "text": "w2: Opened https://example.com/."},
        {"type": "image", "data": data, "mimeType": "image/jpeg"},
        {"type": "text", "text": "- heading \"Example\""},
    ]});
    let out = answered(&result).expect("answered");
    assert_eq!(
        out.report,
        "w2: Opened https://example.com/.\n\n- heading \"Example\""
    );
    let shot = out.shot.expect("the picture");
    assert_eq!((shot.jpeg, shot.width, shot.height), (jpeg(), 2, 3));
    assert!(!out.missed);
}

#[test]
fn an_error_result_is_the_call_s_failure_in_chrome_s_words() {
    let result = json!({"isError": true, "content": [{"type": "text", "text": "no tab w9"}]});
    let failed = answered(&result).err().expect("failed");
    assert_eq!(failed.message(), "no tab w9");
}

#[test]
fn a_picture_of_another_type_is_said_not_passed_on() {
    let result = json!({"content": [{"type": "image", "data": "AAAA", "mimeType": "image/png"}]});
    let out = answered(&result).expect("answered");
    assert!(out.shot.is_none());
    assert!(out.report.contains("image/png"), "{}", out.report);
}

#[test]
fn no_chrome_says_to_install_the_extension_and_tell_the_person() {
    let words = spoken(&Unreached::NoBrowser);
    assert!(
        words.starts_with("Localix Code for Chrome is not connected"),
        "{words}"
    );
    assert!(words.contains("https://code.localix.ai/chrome"), "{words}");
    assert!(words.contains("Tell the person"), "{words}");
    let old = spoken(&Unreached::OldDaemon);
    assert!(old.contains("localixd") && old.contains("update"), "{old}");
    assert!(old.contains("https://code.localix.ai/chrome"), "{old}");
    let failed = spoken(&Unreached::Failed("the socket is gone".into()));
    assert!(failed.contains("the socket is gone"), "{failed}");
}

#[test]
fn an_address_without_a_scheme_is_https_but_this_machine_is_http() {
    assert_eq!(
        web_address("example.com/a").unwrap(),
        "https://example.com/a"
    );
    assert_eq!(
        web_address("localhost:3000").unwrap(),
        "http://localhost:3000"
    );
    assert_eq!(
        web_address("127.0.0.1:80/x").unwrap(),
        "http://127.0.0.1:80/x"
    );
}

#[test]
fn only_the_web_opens_in_chrome() {
    assert!(
        web_address("file:///etc/passwd")
            .unwrap_err()
            .contains("only http")
    );
    assert!(web_address("javascript:alert(1)").is_err());
    assert!(web_address("http://a b").is_err());
}

/// A desk whose Chrome is a stand-in that answers each call with its input and keeps them.
fn desk_with_chrome() -> (Arc<super::Desk>, Arc<Mutex<Vec<Value>>>) {
    let desk = super::super::tests::desk();
    let calls = Arc::new(Mutex::new(Vec::new()));
    let kept = Arc::clone(&calls);
    desk.reach_chrome_by(Box::new(move |params: &Value| {
        kept.lock().unwrap().push(params.clone());
        let said = match params["arguments"]["action"].as_str() {
            Some("list") => "w7 Example https://example.com/".to_string(),
            _ => format!("w7: {}", params["arguments"]),
        };
        Ok(json!({ "content": [{ "type": "text", "text": said }] }))
    }));
    (desk, calls)
}

#[test]
fn the_window_tool_on_a_page_is_one_tools_call_of_chrome_s_window_tool() {
    let (desk, calls) = desk_with_chrome();
    let scratch = crate::testing::Scratch::new();
    let mine = super::super::tests::caller(&desk, scratch.path(), Some("me"));
    let me = mine.call();
    let opened = (desk.window(
        &me,
        &json!({"action": "open", "kind": "browser", "url": "example.com"}),
    ))
    .unwrap();
    assert!(opened.contains("https://example.com"), "{opened}");
    desk.window(
        &me,
        &json!({"action": "interact", "tab": "w7", "click": "e3"}),
    )
    .unwrap();
    desk.window(&me, &json!({"action": "interact", "fill": {"e4": "hi"}}))
        .unwrap();
    let listed = desk.window(&me, &json!({"action": "list"})).unwrap();
    assert!(
        listed.ends_with("In Chrome:\nw7 Example https://example.com/"),
        "{listed}"
    );
    desk.window(&me, &json!({"action": "close", "tabs": ["w7"]}))
        .unwrap();
    let sent: Vec<Value> = calls.lock().unwrap().clone();
    assert!(
        sent.iter().all(|params| params["name"] == "window"),
        "{sent:?}"
    );
    let inputs: Vec<&Value> = sent.iter().map(|params| &params["arguments"]).collect();
    assert_eq!(
        inputs,
        [
            &json!({"action": "open", "kind": "browser", "url": "https://example.com"}),
            &json!({"action": "interact", "tab": "w7", "click": "e3"}),
            &json!({"action": "interact", "fill": {"e4": "hi"}}),
            &json!({"action": "list"}),
            &json!({"action": "close", "tabs": ["w7"]}),
        ]
    );
    desk.shutdown();
}
