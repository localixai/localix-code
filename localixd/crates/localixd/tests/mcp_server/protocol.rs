//! Release 1 protocol checks for `code-mcp`: DNS rebinding `Host` guard on loopback, modern
//! `2026-07-28` OWS/`Mcp-Name` headers, `Resources` (`ui://localix/terminal` &
//! `localix://file/{path}`), SEP-2164 `-32602` vs legacy `-32002`, `structuredContent`, and a token
//! checked before the body is read.

use std::time::Duration;

use localixd_contracts::wire::base64::encode as encode_base64;
use localixd_http::Client as HttpClient;
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::TcpStream;

use super::{post_mcp, raw_http};

fn parse_http_json(raw: &str) -> (u16, Value) {
    let (head, body) = raw
        .split_once("\r\n\r\n")
        .unwrap_or_else(|| panic!("malformed HTTP response: {raw}"));
    let status: u16 = head
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|code| code.parse().ok())
        .unwrap_or_else(|| panic!("bad status line: {head}"));
    let json: Value = serde_json::from_str(body)
        .unwrap_or_else(|err| panic!("non-json body ({status}): {err}: {body}"));
    (status, json)
}

async fn post_modern(
    port: u16,
    token: &str,
    method: &str,
    mcp_name: Option<&str>,
    body: &Value,
) -> (u16, Value) {
    let payload = body.to_string();
    let name_hdr = mcp_name.map_or_else(String::new, |name| format!("Mcp-Name: {name}\r\n"));
    let req = format!(
        "POST /computer HTTP/1.1\r\n\
         Host: 127.0.0.1:{port}\r\n\
         Authorization: Bearer {token}\r\n\
         Content-Type: application/json\r\n\
         MCP-Protocol-Version:  \t2026-07-28\t \r\n\
         Mcp-Method:  {method} \r\n\
         {name_hdr}\
         Content-Length: {}\r\n\
         Connection: close\r\n\r\n\
         {payload}",
        payload.len()
    );
    let raw = raw_http(port, &req).await;
    parse_http_json(&raw)
}

fn modern_meta() -> Value {
    json!({
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientCapabilities": {},
    })
}

pub(super) async fn check_dns_rebinding(mcp_port: u16) {
    let bad_post = raw_http(
        mcp_port,
        "POST /computer HTTP/1.1\r\nHost: evil.example:8082\r\nContent-Type: application/json\r\n\
         Content-Length: 2\r\nConnection: close\r\n\r\n{}",
    )
    .await;
    assert!(bad_post.starts_with("HTTP/1.1 403 "), "got: {bad_post}");

    let bad_options = raw_http(
        mcp_port,
        "OPTIONS /computer HTTP/1.1\r\nHost: evil.example\r\nConnection: close\r\n\r\n",
    )
    .await;
    assert!(
        bad_options.starts_with("HTTP/1.1 403 "),
        "got: {bad_options}"
    );
}

/// A request with no valid token is answered on its headers: it has its 401 while most of the body
/// it announced has not come.
pub(super) async fn check_unauthorized_before_body(mcp_port: u16) {
    for authorization in ["", "Authorization: Bearer not-a-token\r\n"] {
        let mut stream = TcpStream::connect(("127.0.0.1", mcp_port)).await.unwrap();
        let head = format!(
            "POST /computer HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n\
             {authorization}Content-Length: 4000000\r\n\r\n{{\"jsonrpc\""
        );
        stream.write_all(head.as_bytes()).await.unwrap();
        let mut answer = vec![0_u8; 4096];
        let read = tokio::time::timeout(Duration::from_secs(2), stream.read(&mut answer))
            .await
            .expect("no answer before the body came")
            .unwrap();
        let answer = String::from_utf8_lossy(&answer[..read]).to_lowercase();
        assert!(answer.starts_with("http/1.1 401 "), "got: {answer}");
        assert!(answer.contains("www-authenticate: bearer "), "{answer}");
    }
}

pub(super) async fn check_modern_resources_and_structured(
    http: &HttpClient,
    mcp_port: u16,
    resource: &str,
    token: &str,
) {
    check_discover_and_catalog(mcp_port, token).await;
    check_resource_reads(http, mcp_port, resource, token).await;
    check_structured_outputs(http, resource, token).await;
}

async fn check_discover_and_catalog(mcp_port: u16, token: &str) {
    let (status, discover) = post_modern(
        mcp_port,
        token,
        "server/discover",
        None,
        &json!({
            "jsonrpc": "2.0",
            "id": 100,
            "method": "server/discover",
            "params": { "_meta": modern_meta() }
        }),
    )
    .await;
    assert_eq!(status, 200, "{discover}");
    assert!(discover["result"]["capabilities"]["resources"].is_object());
    assert_eq!(
        discover["result"]["capabilities"]["extensions"]["io.modelcontextprotocol/ui"]["mimeTypes"]
            [0],
        "text/html;profile=mcp-app"
    );

    let (status, listed) = post_modern(
        mcp_port,
        token,
        "resources/list",
        None,
        &json!({
            "jsonrpc": "2.0",
            "id": 101,
            "method": "resources/list",
            "params": { "_meta": modern_meta() }
        }),
    )
    .await;
    assert_eq!(status, 200, "{listed}");
    assert_eq!(listed["result"]["cacheScope"], "public");
    assert_eq!(
        listed["result"]["resources"][0]["uri"],
        "ui://localix/terminal"
    );
    assert_eq!(
        listed["result"]["resources"][0]["mimeType"],
        "text/html;profile=mcp-app"
    );

    let (status, templates) = post_modern(
        mcp_port,
        token,
        "resources/templates/list",
        None,
        &json!({
            "jsonrpc": "2.0",
            "id": 102,
            "method": "resources/templates/list",
            "params": { "_meta": modern_meta() }
        }),
    )
    .await;
    assert_eq!(status, 200, "{templates}");
    assert_eq!(
        templates["result"]["resourceTemplates"][0]["uriTemplate"],
        "localix://file/{path}"
    );
}

async fn check_resource_reads(http: &HttpClient, mcp_port: u16, resource: &str, token: &str) {
    let encoded_ui = format!("=?base64?{}?=", encode_base64(b"ui://localix/terminal"));
    let (status, ui_res) = post_modern(
        mcp_port,
        token,
        "resources/read",
        Some(&encoded_ui),
        &json!({
            "jsonrpc": "2.0",
            "id": 103,
            "method": "resources/read",
            "params": { "uri": "ui://localix/terminal", "_meta": modern_meta() }
        }),
    )
    .await;
    assert_eq!(status, 200, "{ui_res}");
    assert_eq!(ui_res["result"]["cacheScope"], "public");
    let html = ui_res["result"]["contents"][0]["text"].as_str().unwrap();
    assert!(html.contains("ui/initialize"), "missing MCP Apps bridge");
    assert!(ui_res["result"]["contents"][0]["_meta"]["ui"]["csp"].is_object());

    let (status, file_res) = post_modern(
        mcp_port,
        token,
        "resources/read",
        Some("localix://file/hello.txt"),
        &json!({
            "jsonrpc": "2.0",
            "id": 104,
            "method": "resources/read",
            "params": { "uri": "localix://file/hello.txt", "_meta": modern_meta() }
        }),
    )
    .await;
    assert_eq!(status, 200, "{file_res}");
    assert_eq!(file_res["result"]["cacheScope"], "private");
    assert_eq!(file_res["result"]["ttlMs"], 0);
    assert_eq!(file_res["result"]["contents"][0]["text"], "alpha\ngamma\n");

    check_resource_errors(http, mcp_port, resource, token).await;
}

async fn check_resource_errors(http: &HttpClient, mcp_port: u16, resource: &str, token: &str) {
    let (status, mismatch) = post_modern(
        mcp_port,
        token,
        "resources/read",
        Some("localix://file/wrong.txt"),
        &json!({
            "jsonrpc": "2.0",
            "id": 105,
            "method": "resources/read",
            "params": { "uri": "localix://file/hello.txt", "_meta": modern_meta() }
        }),
    )
    .await;
    assert_eq!(status, 400, "{mismatch}");
    assert_eq!(mismatch["error"]["code"], -32020);

    let (status, missing_modern) = post_modern(
        mcp_port,
        token,
        "resources/read",
        Some("localix://file/missing.txt"),
        &json!({
            "jsonrpc": "2.0",
            "id": 106,
            "method": "resources/read",
            "params": { "uri": "localix://file/missing.txt", "_meta": modern_meta() }
        }),
    )
    .await;
    assert_eq!(status, 400, "{missing_modern}");
    assert_eq!(missing_modern["error"]["code"], -32602);
    assert_eq!(
        missing_modern["error"]["data"]["uri"],
        "localix://file/missing.txt"
    );

    let (status, missing_legacy) = post_mcp(
        http,
        resource,
        token,
        &json!({
            "jsonrpc": "2.0",
            "id": 107,
            "method": "resources/read",
            "params": { "uri": "localix://file/missing.txt" }
        }),
    )
    .await;
    assert_eq!(status, 200, "{missing_legacy}");
    assert_eq!(missing_legacy["error"]["code"], -32002);
    assert_eq!(
        missing_legacy["error"]["data"]["uri"],
        "localix://file/missing.txt"
    );
}

async fn check_structured_outputs(http: &HttpClient, resource: &str, token: &str) {
    let (status, sys) = post_mcp(
        http,
        resource,
        token,
        &json!({
            "jsonrpc": "2.0",
            "id": 108,
            "method": "tools/call",
            "params": { "name": "workspace", "arguments": { "action": "info" } }
        }),
    )
    .await;
    assert_eq!(status, 200, "{sys}");
    assert!(sys["result"]["structuredContent"]["hostname"].is_string());
    assert!(sys["result"]["structuredContent"]["localixd"].is_string());

    let (status, sh) = post_mcp(
        http,
        resource,
        token,
        &json!({
            "jsonrpc": "2.0",
            "id": 109,
            "method": "tools/call",
            "params": { "name": "bash", "arguments": { "command": "cat hello.txt" } }
        }),
    )
    .await;
    assert_eq!(status, 200, "{sh}");
    let sc = &sh["result"]["structuredContent"];
    assert_eq!(sc["kind"], "bash");
    assert_eq!(sc["status"], "exited");
    assert_eq!(sc["exit_code"], 0);
    assert!(sc["job_id"].is_null());
    assert!(sc["output"].as_str().unwrap().contains("gamma"));
}
