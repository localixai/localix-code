//! A client that sends its requests without waiting for the answers (LXD-048; P2, S6): the shell
//! must answer every one, however far the store falls behind, and never stop with its mailbox,
//! the store's queue and the store's answers all full of each other's work. The real shell,
//! adapters and SQLite store, over an in-memory transport, on a real clock: a stop is a deadlock
//! the deadline names.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

use std::time::Duration;

use localixd::adapters::{Accepted, Adapters};
use localixd::log::Logger;
use localixd::shell::{self, MAILBOX, Mail};
use localixd::store::{Queues, StoreLink};
use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ids::DeviceId;
use localixd_core::{Core, Input};
use localixd_store::SqliteStore;
use localixd_testkit::boot;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, duplex, split};
use tokio::sync::mpsc;

/// Far more requests than the mailbox, the store's queue and its answers hold together.
const REQUESTS: u64 = 20_000;

fn grant(device: &str) -> DeviceGrant {
    DeviceGrant {
        device: DeviceId::try_from(device.to_owned()).unwrap(),
        name: device.to_owned(),
        ..DeviceGrant::owner()
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn requests_sent_without_waiting_are_all_answered() {
    let dir = tempfile::tempdir().unwrap();
    let (post, mailbox) = mpsc::channel(MAILBOX);
    let store = SqliteStore::open(&dir.path().join("daemon.db")).unwrap();
    let store = StoreLink::start(store, Queues::Kept);
    let mut adapters = Adapters::new(post.clone(), store, Logger::from_env(Some("off")));
    let shell = tokio::spawn(async move {
        shell::run(Core::new(boot(7)), mailbox, &mut adapters).await;
        adapters.flush().await;
    });
    let (daemon, client) = duplex(1 << 20);
    let (read, write) = split(daemon);
    let accepted = Accepted {
        lines: localixd_transport::over(read, write, 32 << 20),
        grant: grant("fast"),
        ends_daemon: false,
        revoke: None,
        regranted: None,
        listener: false,
    };
    post.send(Mail::Open(accepted)).await.unwrap();
    let (read, mut write) = split(client);
    let mut lines = BufReader::new(read).lines();
    let meta = localixd_contracts::meta::advertisement();
    let init = json!({ "jsonrpc": "2.0", "id": 0, "method": "initialize", "params": {
        "protocolVersion": 2, "capabilities": { "_meta": meta }, "info": { "name": "fast", "version": "0" } } });
    write
        .write_all(format!("{init}\n").as_bytes())
        .await
        .unwrap();
    let sender = tokio::spawn(async move {
        for id in 1..=REQUESTS {
            let set = json!({ "jsonrpc": "2.0", "id": id, "method": "_ai.localix/prefs/set",
                "params": { "key": format!("lab.k{}", id % 64), "value": id } });
            write
                .write_all(format!("{set}\n").as_bytes())
                .await
                .unwrap();
        }
        write
    });
    // Each answer must come within a while of the one before: a stop, not slowness, fails.
    let mut answered = 0;
    while answered < REQUESTS {
        let line = tokio::time::timeout(Duration::from_secs(10), lines.next_line())
            .await
            .unwrap_or_else(|_| {
                panic!("the shell stopped answering after {answered} of {REQUESTS}: its mailbox, the store's queue and its answers wait on each other")
            })
            .unwrap()
            .expect("the connection ended");
        let message: Value = serde_json::from_str(&line).unwrap();
        if message["id"].as_u64().is_some_and(|id| id > 0) {
            assert!(message.get("error").is_none(), "{message}");
            answered += 1;
        }
    }
    assert_eq!(answered, REQUESTS);
    let _write = sender.await.unwrap();
    post.send(Mail::Input(Input::Shutdown)).await.unwrap();
    drop(post);
    shell.await.unwrap();
}
