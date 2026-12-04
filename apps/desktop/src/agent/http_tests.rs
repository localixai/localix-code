//! Tests of `http`: the door over a real socket on the loopback.

use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;

use serde_json::{Value, json};

use super::*;
use crate::agent::{Grant, Output, Tool};

struct Says;

impl Toolbox for Says {
    fn instructions(&self) -> String {
        "Says.".into()
    }

    fn tools(&self) -> Vec<Tool> {
        vec![Tool {
            name: "say",
            title: "Say",
            description: "Says who calls.".into(),
            input: json!({"type": "object"}),
            reads_only: true,
        }]
    }

    fn call(&self, grant: &Grant, _name: &str, _args: &Value) -> Output {
        Output {
            text: format!("{} in {}", grant.chat, grant.project.display()),
            ..Output::default()
        }
    }
}

const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

fn door() -> Door {
    let grants = Arc::new(Grants::default());
    let grant = Grant {
        chat: "c4".into(),
        project: PathBuf::from("/shop"),
    };
    grants.give(TOKEN.into(), grant);
    open(Arc::new(Says), grants).unwrap()
}

/// One request written on `stream` and its answer read: the status and the body.
fn exchange(stream: &mut TcpStream, head: &str, body: &str) -> (u16, String) {
    let request = format!("{head}Content-Length: {}\r\n\r\n{body}", body.len());
    stream.write_all(request.as_bytes()).unwrap();
    let mut got = Vec::new();
    let mut byte = [0u8; 1];
    while !got.ends_with(b"\r\n\r\n") {
        assert_eq!(
            stream.read(&mut byte).unwrap(),
            1,
            "{}",
            String::from_utf8_lossy(&got)
        );
        got.push(byte[0]);
    }
    let head = String::from_utf8_lossy(&got).to_string();
    let status = head.get(9..12).unwrap().parse().unwrap();
    let length: usize = (head.lines())
        .find_map(|line| line.strip_prefix("Content-Length: "))
        .map_or(0, |n| n.trim().parse().unwrap());
    let mut body = vec![0; length];
    stream.read_exact(&mut body).unwrap();
    (status, String::from_utf8(body).unwrap())
}

fn post(door: &Door, headers: &str, body: &str) -> (u16, String) {
    let address = door
        .url()
        .trim_start_matches("http://")
        .trim_end_matches("/mcp");
    let mut stream = TcpStream::connect(address).unwrap();
    exchange(
        &mut stream,
        &format!("POST /mcp HTTP/1.1\r\nHost: {address}\r\n{headers}"),
        body,
    )
}

const CALL: &str = r#"{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"say"}}"#;

#[test]
fn a_granted_call_is_answered_as_its_grant_holder() {
    let door = door();
    assert!(door.url().starts_with("http://127.0.0.1:"));
    let (status, body) = post(&door, &format!("Authorization: Bearer {TOKEN}\r\n"), CALL);
    assert_eq!(status, 200, "{body}");
    let said: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(said["result"]["content"][0]["text"], "c4 in /shop");
}

#[test]
fn no_token_a_wrong_one_or_a_web_page_is_refused() {
    let door = door();
    assert_eq!(post(&door, "", CALL).0, 401);
    assert_eq!(post(&door, "Authorization: Bearer nope\r\n", CALL).0, 401);
    let page = format!("Authorization: Bearer {TOKEN}\r\nOrigin: https://example.com\r\n");
    assert_eq!(post(&door, &page, CALL).0, 403);
}

#[test]
fn only_a_post_to_mcp_is_served_and_a_notification_gets_no_body() {
    let door = door();
    let address = door
        .url()
        .trim_start_matches("http://")
        .trim_end_matches("/mcp");
    let auth = format!("Authorization: Bearer {TOKEN}\r\n");
    let mut stream = TcpStream::connect(address).unwrap();
    let get = format!("GET /mcp HTTP/1.1\r\n{auth}");
    assert_eq!(exchange(&mut stream, &get, "").0, 405);
    let mut stream = TcpStream::connect(address).unwrap();
    let other = format!("POST /other HTTP/1.1\r\n{auth}");
    assert_eq!(exchange(&mut stream, &other, CALL).0, 404);
    let note = r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#;
    assert_eq!(post(&door, &auth, note), (202, String::new()));
    let (status, body) = post(&door, &auth, "{not json");
    assert_eq!(status, 400);
    assert!(body.contains("-32700"), "{body}");
}

#[test]
fn one_connection_carries_one_request_after_another() {
    let door = door();
    let address = door
        .url()
        .trim_start_matches("http://")
        .trim_end_matches("/mcp");
    let mut stream = TcpStream::connect(address).unwrap();
    let head = format!("POST /mcp HTTP/1.1\r\nAuthorization: Bearer {TOKEN}\r\n");
    for _ in 0..3 {
        assert_eq!(exchange(&mut stream, &head, CALL).0, 200);
    }
}

#[test]
fn a_body_too_big_is_refused_before_it_is_read() {
    let door = door();
    let address = door
        .url()
        .trim_start_matches("http://")
        .trim_end_matches("/mcp");
    let mut stream = TcpStream::connect(address).unwrap();
    let head = format!(
        "POST /mcp HTTP/1.1\r\nAuthorization: Bearer {TOKEN}\r\nContent-Length: {}\r\n\r\n",
        MAX_BODY + 1
    );
    stream.write_all(head.as_bytes()).unwrap();
    let mut answer = [0u8; 12];
    stream.read_exact(&mut answer).unwrap();
    assert_eq!(&answer, b"HTTP/1.1 413");
}
