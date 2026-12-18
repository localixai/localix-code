//! End-to-end integration test for `code-mcp` (`localixd-mcp-server`):
//! HTTP client -> `code-mcp` (OAuth 2.1 RS256 + RFC 9728) -> real `relay-server` -> real
//! `localixd serve` over `Noise_IK` E2E encryption.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

#[path = "mcp_server/protocol.rs"]
mod protocol;

use std::path::Path;
use std::time::{Duration, Instant};

use localixd_conformance::issuer::{self, SUBJECT};
use localixd_conformance::serve::{self, Serve};
use localixd_conformance::{Home, Options, Relay};
use localixd_http::Client as HttpClient;
use localixd_mcp_server::config::Config;
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;

async fn raw_http(port: u16, request: &str) -> String {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut response = String::new();
    stream.read_to_string(&mut response).await.unwrap();
    response
}

async fn post_mcp(http: &HttpClient, url: &str, token: &str, body: &Value) -> (u16, Value) {
    let bytes = body.to_string().into_bytes();
    let (status, raw) = http
        .post_json_bearer(url, token, &bytes, 4 * 1024 * 1024)
        .await
        .unwrap();
    let parsed: Value = serde_json::from_slice(&raw).unwrap_or_else(|err| {
        panic!(
            "non-json response ({status}): {err}: {}",
            String::from_utf8_lossy(&raw)
        )
    });
    (status, parsed)
}

async fn call_tool(
    http: &HttpClient,
    url: &str,
    token: &str,
    id: u64,
    name: &str,
    arguments: Value,
) -> (bool, String) {
    let body = json!({
        "jsonrpc": "2.0",
        "id": id,
        "method": "tools/call",
        "params": { "name": name, "arguments": arguments }
    });
    let (status, reply) = post_mcp(http, url, token, &body).await;
    assert_eq!(status, 200, "tools/call {name}: {reply}");
    assert!(
        reply.get("error").is_none(),
        "unexpected rpc error for {name}: {reply}"
    );
    let is_error = reply["result"]["isError"].as_bool().unwrap_or(false);
    let text = reply["result"]["content"][0]["text"]
        .as_str()
        .unwrap_or("")
        .to_owned();
    (is_error, text)
}

async fn wait_for_computer_online(http: &HttpClient, url: &str, token: &str) -> String {
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        let (is_err, text) = call_tool(http, url, token, 10, "list_computers", json!({})).await;
        if !is_err && text.contains("online") {
            return text;
        }
        assert!(
            Instant::now() < deadline,
            "localixd did not appear online via code-mcp list_computers; last: {text}"
        );
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
}

async fn check_discovery_and_auth(
    http: &HttpClient,
    mcp_port: u16,
    resource: &str,
    issuer_url: &str,
) {
    let expected_meta =
        format!("http://127.0.0.1:{mcp_port}/.well-known/oauth-protected-resource/computer");
    let ready = http
        .get(&format!("http://127.0.0.1:{mcp_port}/ready"), 4096)
        .await
        .unwrap();
    assert_eq!(
        serde_json::from_slice::<Value>(&ready).unwrap()["ready"],
        true
    );

    let meta_bytes = http.get(&expected_meta, 16 * 1024).await.unwrap();
    let meta: Value = serde_json::from_slice(&meta_bytes).unwrap();
    assert_eq!(meta["resource"], resource);
    assert_eq!(meta["authorization_servers"], json!([issuer_url]));

    let unauth = raw_http(
        mcp_port,
        &format!(
            "POST /computer HTTP/1.1\r\nHost: 127.0.0.1:{mcp_port}\r\nContent-Type: \
             application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{{}}"
        ),
    )
    .await;
    assert!(unauth.starts_with("HTTP/1.1 401 "), "got: {unauth}");
    assert!(
        unauth.contains(&format!("resource_metadata=\"{expected_meta}\"")),
        "missing resource_metadata challenge: {unauth}"
    );

    let bad_token = issuer::mcp_token(
        issuer_url,
        "https://other.example/mcp",
        SUBJECT,
        "remote-agent",
        300,
        2,
    );
    let (status, _) = http
        .post_json_bearer(
            resource,
            &bad_token,
            br#"{"jsonrpc":"2.0","id":99,"method":"tools/list","params":{}}"#,
            4096,
        )
        .await
        .unwrap();
    assert_eq!(status, 401);
}

async fn check_initialize_and_list(http: &HttpClient, resource: &str, token: &str) {
    let (status, init) = post_mcp(
        http,
        resource,
        token,
        &json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": { "protocolVersion": "2025-11-25" }
        }),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(init["result"]["serverInfo"]["name"], "localix-computer");

    let (status, listed) = post_mcp(
        http,
        resource,
        token,
        &json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {} }),
    )
    .await;
    assert_eq!(status, 200);
    let tool_names: Vec<&str> = listed["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|t| t["name"].as_str())
        .collect();
    assert!(tool_names.contains(&"list_computers"));
    assert!(tool_names.contains(&"use_workspace"));
    assert!(tool_names.contains(&"shell"));

    let computers_text = wait_for_computer_online(http, resource, token).await;
    assert!(computers_text.contains("online"), "{computers_text}");
}

async fn check_workspace_files_and_shell(
    http: &HttpClient,
    resource: &str,
    token: &str,
) -> tempfile::TempDir {
    let work = tempfile::tempdir().unwrap();
    let work_path = work.path().canonicalize().unwrap();
    std::fs::write(
        work_path.join("AGENTS.md"),
        "# Rules\nAlways test remote MCP.\n",
    )
    .unwrap();

    let (is_err, ws_text) = call_tool(
        http,
        resource,
        token,
        20,
        "use_workspace",
        json!({ "path": work_path.to_string_lossy() }),
    )
    .await;
    assert!(!is_err, "use_workspace failed: {ws_text}");
    assert!(ws_text.contains("Always test remote MCP."), "{ws_text}");

    let (is_err, written) = call_tool(
        http,
        resource,
        token,
        21,
        "write_file",
        json!({ "path": "hello.txt", "content": "alpha\nbeta\n" }),
    )
    .await;
    assert!(!is_err, "write_file failed: {written}");

    let (is_err, edited) = call_tool(
        http,
        resource,
        token,
        22,
        "edit_file",
        json!({ "path": "hello.txt", "old_text": "beta", "new_text": "gamma" }),
    )
    .await;
    assert!(!is_err, "edit_file failed: {edited}");

    let (is_err, read_back) = call_tool(
        http,
        resource,
        token,
        23,
        "read_file",
        json!({ "path": "hello.txt" }),
    )
    .await;
    assert!(!is_err, "read_file failed: {read_back}");
    assert!(read_back.contains("gamma"), "{read_back}");

    let (is_err, sh_out) = call_tool(
        http,
        resource,
        token,
        24,
        "shell",
        json!({ "command": "cat hello.txt" }),
    )
    .await;
    assert!(!is_err, "shell failed: {sh_out}");
    assert!(
        sh_out.contains("alpha") && sh_out.contains("gamma"),
        "{sh_out}"
    );
    work
}

#[test]
fn remote_http_mcp_reaches_localixd_over_relay_e2e() {
    let issuer = issuer::serve(Duration::from_secs(5)).unwrap();
    let mcp_port = serve::free_port().unwrap();
    let resource = format!("http://127.0.0.1:{mcp_port}/computer");

    let relay = Relay::start(&Options::new(issuer.url()).mcp_resource(&resource)).unwrap();
    let home = Home::new();
    let binary = Path::new(env!("CARGO_BIN_EXE_localixd"));
    serve::write_relay_by_account(&home, issuer.url(), &relay.url()).unwrap();
    let _serve = Serve::start(binary, &home).unwrap();
    serve::sign_in(binary, &home, &issuer).unwrap();

    let cfg = Config::parse_toml(&format!(
        r#"
        bind = "127.0.0.1:{mcp_port}"
        resource = "{resource}"
        issuer = "{}"
        relay = "{}"
        "#,
        issuer.url(),
        relay.url()
    ))
    .unwrap();
    let (device, noise) = localixd_mcp_server::make_keys(None).unwrap();
    let rt = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .unwrap();
    rt.block_on(async move {
        let listener = TcpListener::bind(("127.0.0.1", mcp_port)).await.unwrap();
        let (stop_tx, stop_rx) = oneshot::channel::<()>();
        let server_task = tokio::spawn(async move {
            let _ = localixd_mcp_server::serve(cfg, device, noise, listener, async {
                let _ = stop_rx.await;
            })
            .await;
        });

        let http = HttpClient::new(Duration::from_secs(15));
        protocol::check_dns_rebinding(mcp_port).await;
        check_discovery_and_auth(&http, mcp_port, &resource, issuer.url()).await;
        let token = issuer::mcp_token(issuer.url(), &resource, SUBJECT, "remote-agent", 300, 1);
        check_initialize_and_list(&http, &resource, &token).await;
        let _work = check_workspace_files_and_shell(&http, &resource, &token).await;
        protocol::check_modern_resources_and_structured(&http, mcp_port, &resource, &token).await;

        let _ = stop_tx.send(());
        server_task.await.unwrap();
    });
}
