//! This machine's browser on the socket: the same socket as `local`, asked for as the narrower
//! device `browser` (`?device=browser`), whose grant keeps it to its chats' folder under the
//! person's home; any other device asked for there is refused.

use futures::{SinkExt as _, StreamExt as _};
use localixd_conformance::Home;
use localixd_transport::Socket;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest as _;

use crate::support::{WITHIN, get, plain, serve, stop, upgrade_headers};

/// The `ai.localix/daemon` access the socket's `initialize` answers at `url`.
async fn access_at(home: &Home, url: &str) -> serde_json::Value {
    let stream = Socket::dial(&home.path().join("daemon.sock"))
        .await
        .unwrap();
    let request = url.into_client_request().unwrap();
    let (mut socket, _) = tokio_tungstenite::client_async(request, stream)
        .await
        .unwrap();
    let initialize = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":2,"capabilities":{},"info":{"name":"listen-test","version":"0"}}}"#;
    socket.send(Message::text(initialize)).await.unwrap();
    let answer = tokio::time::timeout(WITHIN, socket.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    let read: serde_json::Value = serde_json::from_str(answer.to_text().unwrap()).unwrap();
    read["result"]["_meta"]["ai.localix/daemon"]["access"].clone()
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
