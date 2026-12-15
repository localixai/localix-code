//! This machine's browser on the socket: the same socket as `local`, asked for as the narrower
//! device `browser` (`?device=browser`), whose grant keeps it to its chats' folder under the
//! person's home; any other device asked for there is refused. It serves the machine's browser
//! (`_ai.localix/browser/serve`), which a program on the plain socket (`local`) then drives.

use futures::{SinkExt as _, StreamExt as _};
use localixd_conformance::Home;
use localixd_transport::{LocalStream, Socket};
use serde_json::{Value, json};
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest as _;

use crate::support::{WITHIN, get, plain, serve, stop, upgrade_headers};

/// A connection of the socket at `url`.
type Client = WebSocketStream<LocalStream>;

/// Sends `message` on `socket` and reads the next message it is sent.
async fn said(socket: &mut Client, message: Value) -> Value {
    socket
        .send(Message::text(message.to_string()))
        .await
        .unwrap();
    heard(socket).await
}

/// The next message `socket` is sent.
async fn heard(socket: &mut Client) -> Value {
    let message = tokio::time::timeout(WITHIN, socket.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    serde_json::from_str(message.to_text().unwrap()).unwrap()
}

/// A connection of the socket at `url` that said `initialize`, and the answer's
/// `ai.localix/daemon`.
async fn opened(home: &Home, url: &str) -> (Client, Value) {
    let stream = Socket::dial(&home.path().join("daemon.sock"))
        .await
        .unwrap();
    let request = url.into_client_request().unwrap();
    let (mut socket, _) = tokio_tungstenite::client_async(request, stream)
        .await
        .unwrap();
    let info = json!({ "name": "listen-test", "version": "0" });
    let params = json!({ "protocolVersion": 2, "capabilities": {}, "info": info });
    let initialize = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": params });
    let read = said(&mut socket, initialize).await;
    (socket, read["result"]["_meta"]["ai.localix/daemon"].clone())
}

/// The `ai.localix/daemon` access the socket's `initialize` answers at `url`.
async fn access_at(home: &Home, url: &str) -> Value {
    opened(home, url).await.1["access"].clone()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_browser_asks_the_socket_for_its_own_narrower_device() {
    let home = Home::new();
    let serve = serve(&home).await;
    let local = access_at(&home, "ws://localhost/acp").await;
    assert_eq!(local["device"], "local");
    assert_eq!(local["decisions"]["terminals.shell"], "allow");
    let browser = access_at(&home, "ws://localhost/acp?device=browser").await;
    assert_eq!(browser["device"], "browser");
    let folders = browser["folders"].as_array().unwrap();
    assert_eq!(folders.len(), 1);
    assert!(
        folders[0].as_str().unwrap().ends_with("/.localix/chrome"),
        "{folders:?}"
    );
    for refused in [
        "terminals.shell",
        "fs.browse",
        "git.write",
        "devices.manage",
        "mcp.local",
        "agents.login",
        "daemon.update",
    ] {
        assert_eq!(browser["decisions"][refused], "deny", "{refused}");
    }
    assert_eq!(browser["decisions"]["sessions.start"], "allow");
    assert_eq!(browser["decisions"]["files.write"], "allow");
    let other = plain(
        Socket::dial(&home.path().join("daemon.sock"))
            .await
            .unwrap(),
        &get("/acp?device=phone", upgrade_headers()),
    )
    .await;
    assert_eq!(other, "403 the socket is this machine or its browser");
    stop(serve).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_program_here_drives_the_browser_the_extension_serves() {
    let home = Home::new();
    let serve = serve(&home).await;
    let (mut app, daemon) = opened(&home, "ws://localhost/acp").await;
    assert_eq!(daemon["browser"], true);
    let call = |id: u64| {
        let params = json!({ "method": "tools/call", "params": { "name": "tabs" } });
        json!({ "jsonrpc": "2.0", "id": id, "method": "_ai.localix/browser/call", "params": params })
    };
    let none = said(&mut app, call(2)).await;
    assert_eq!(none["error"]["code"], -32012, "{none}");
    assert_eq!(none["error"]["data"], json!({ "reason": "no_browser" }));
    let (mut chrome, _) = opened(&home, "ws://localhost/acp?device=browser").await;
    let serving = json!({ "serverId": "srv-b" });
    let serve_it = json!({ "jsonrpc": "2.0", "id": 2, "method": "_ai.localix/browser/serve", "params": serving });
    let refused = said(&mut app, serve_it.clone()).await;
    assert_eq!(
        refused["error"]["code"], -32003,
        "only the browser serves: {refused}"
    );
    assert_eq!(said(&mut chrome, serve_it).await["result"], json!({}));
    app.send(Message::text(call(3).to_string())).await.unwrap();
    let asked = heard(&mut chrome).await;
    assert_eq!(asked["method"], "mcp/message");
    assert_eq!(asked["params"]["serverId"], "srv-b");
    assert_eq!(asked["params"]["method"], "tools/call");
    assert_eq!(asked["params"]["params"], json!({ "name": "tabs" }));
    assert!(
        asked["params"]["_meta"]["ai.localix/caller"].is_u64(),
        "the caller named: {asked}"
    );
    let result = json!({ "content": [{ "type": "text", "text": "2 tabs" }] });
    let answer = json!({ "jsonrpc": "2.0", "id": asked["id"], "result": { "result": result } });
    chrome
        .send(Message::text(answer.to_string()))
        .await
        .unwrap();
    let got = heard(&mut app).await;
    assert_eq!(got["id"], 3);
    assert_eq!(got["result"], result);
    let driven = said(&mut chrome, call(4)).await;
    assert_eq!(
        driven["error"]["code"], -32003,
        "the browser drives no browser: {driven}"
    );
    stop(serve).await;
}
