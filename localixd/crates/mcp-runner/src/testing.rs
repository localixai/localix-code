//! What the unit tests share: a connection to a computer played by the test, over memory.

use futures::{SinkExt as _, StreamExt as _};
use localixd_contracts::ext::machine::MachineInfoResult;
use localixd_transport::{CLIENT_MESSAGE_BYTES, Lines, over};
use serde_json::{Value, json};

use crate::client::ClientHandle;
use crate::pool::Target;

/// Both ends of one connection in memory: the client's, and the computer's.
pub(crate) fn lines() -> (Lines, Lines) {
    let (near, far) = tokio::io::duplex(64 * 1024);
    let [client, computer] = [near, far].map(|io| {
        let (read, write) = tokio::io::split(io);
        over(read, write, CLIENT_MESSAGE_BYTES)
    });
    (client, computer)
}

/// The next request the computer is sent: its id and method.
pub(crate) async fn asked(computer: &mut Lines) -> (u64, String) {
    let line = computer.1.next().await.unwrap().unwrap();
    let request: Value = serde_json::from_str(&line).unwrap();
    let method = request["method"].as_str().unwrap().to_owned();
    (request["id"].as_u64().unwrap(), method)
}

/// A client connected to a computer the test plays, and that computer's end.
pub(crate) async fn connected() -> (ClientHandle, Lines) {
    let (client, mut computer) = lines();
    let (handle, ()) = tokio::join!(ClientHandle::connect(client), async {
        let (id, _initialize) = asked(&mut computer).await;
        let answer = json!({ "jsonrpc": "2.0", "id": id, "result": {} });
        computer.0.send(answer.to_string()).await.unwrap();
    });
    (handle.unwrap(), computer)
}

/// The computer `id` as it answered `name` and `hostname` of itself.
pub(crate) fn target(client: ClientHandle, id: &str, (name, hostname): (&str, &str)) -> Target {
    let info: MachineInfoResult = serde_json::from_value(json!({
        "os": "linux", "kernel": "6.1", "arch": "x86_64", "name": name, "hostname": hostname,
        "cpus": 1, "memory": 1, "daemon": { "version": "0.0.0", "startedAt": "2026-12-22T00:00:00.000Z", "uptimeSeconds": 1 },
    }))
    .unwrap();
    Target {
        device_id: Some(id.to_owned()),
        client,
        info,
        cwd: None,
    }
}
