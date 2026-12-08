//! The bridge's edge over a real loopback socket: what is refused before the core hears of it
//! (another method, a browser's page, a foreign host, a wrong secret or path, a body with no
//! length or past its bound, one not JSON), and a call carried to the core and its reply back.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

use super::*;
use serde_json::json;
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};

/// The status and body of one request sent whole to `port`.
async fn send(port: u16, request: String) -> (u16, String) {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut response = String::new();
    stream.read_to_string(&mut response).await.unwrap();
    let (head, body) = response.split_once("\r\n\r\n").unwrap();
    let status = head.split(' ').nth(1).unwrap().parse().unwrap();
    (status, body.to_owned())
}

/// A request of `method` to `path` with `headers` and `body`, its length said.
fn request(method: &str, path: &str, headers: &str, body: &str) -> String {
    let length = body.len();
    format!("{method} {path} HTTP/1.1\r\n{headers}content-length: {length}\r\n\r\n{body}")
}

#[tokio::test]
async fn what_is_not_meant_for_the_bridge_is_refused_and_a_call_is_carried_both_ways() {
    let (mailbox, mut mail) = mpsc::channel(8);
    let mut tasks = JoinSet::new();
    let (link, base) = start(&mut tasks, mailbox, Logger::from_env(Some("off")))
        .await
        .unwrap();
    let rest = base.strip_prefix("http://127.0.0.1:").unwrap();
    let (port, secret) = rest.split_once("/mcp/").unwrap();
    let port: u16 = port.parse().unwrap();
    assert_eq!(secret.len(), 64, "256 bits drawn");
    let path = format!("/mcp/{secret}/new-00000000000000ab/the%20browser");
    let host = "host: 127.0.0.1\r\n";
    let ping = json!({ "jsonrpc": "2.0", "id": 1, "method": "ping" }).to_string();
    let refused = [
        (request("GET", &path, host, ""), 405),
        (request("DELETE", &path, host, ""), 405),
        (request("POST", &path, "", &ping), 403),
        (request("POST", &path, "host: evil.example\r\n", &ping), 403),
        (
            request(
                "POST",
                &path,
                &format!("{host}origin: http://127.0.0.1\r\n"),
                &ping,
            ),
            403,
        ),
        (
            request("POST", "/mcp/wrong/new-00000000000000ab/b", host, &ping),
            404,
        ),
        (
            request("POST", &format!("/mcp/{secret}/a"), host, &ping),
            404,
        ),
        (request("POST", &format!("{path}/more"), host, &ping), 404),
        (
            request("POST", &format!("/mcp/{secret}/%zz/b"), host, &ping),
            404,
        ),
        (format!("POST {path} HTTP/1.1\r\n{host}\r\n{ping}"), 411),
        // Refused from its length alone: the body is never read (nor sent here).
        (
            format!(
                "POST {path} HTTP/1.1\r\n{host}content-length: {}\r\n\r\n",
                MOST_BODY_BYTES + 1
            ),
            413,
        ),
        (request("POST", &path, host, "{not json"), 400),
    ];
    for (sent, status) in refused {
        let first = sent.lines().next().unwrap_or_default().to_owned();
        assert_eq!(send(port, sent).await.0, status, "{first}");
    }
    assert!(mail.try_recv().is_err(), "the core heard none of them");

    let posting = tokio::spawn(send(port, request("POST", &path, host, &ping)));
    let Some(Mail::Input(Input::Mcp(call))) = mail.recv().await else {
        panic!("a call for the core")
    };
    assert_eq!(
        (call.chat.as_str(), call.server.as_str()),
        ("new-00000000000000ab", "the browser")
    );
    assert_eq!(
        call.message,
        json!({ "jsonrpc": "2.0", "id": 1, "method": "ping" })
    );
    let response = json!({ "jsonrpc": "2.0", "id": 1, "result": {} });
    link.reply(call.id, McpReply::Answer(response.clone()))
        .await;
    assert_eq!(posting.await.unwrap(), (200, response.to_string()));

    let posting = tokio::spawn(send(port, request("POST", &path, host, &ping)));
    let Some(Mail::Input(Input::Mcp(call))) = mail.recv().await else {
        panic!("a call for the core")
    };
    link.reply(call.id, McpReply::Accepted).await;
    assert_eq!(posting.await.unwrap(), (202, String::new()));
}
