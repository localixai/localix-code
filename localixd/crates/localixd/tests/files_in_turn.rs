//! Changes of files sent at once by a client that waits for no answer, through the real shell and
//! adapters over an in-memory transport: in one folder, and in one inside it, each is made only
//! once the one before it has ended (`localixd_core::files`), so what a call checked is so still
//! when it is made. Two calls that would make a git folder between them never do (S2).

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use localixd::adapters::{Accepted, Adapters};
use localixd::git::GitShell;
use localixd::log::Logger;
use localixd::shell::{self, MAILBOX, Mail};
use localixd::store::{Queues, StoreLink};
use localixd_contracts::access::DeviceGrant;
use localixd_core::{Core, Input};
use localixd_store::SqliteStore;
use localixd_testkit::boot;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, duplex, split};
use tokio::sync::mpsc;

fn call(id: u64, method: &str, params: &Value) -> String {
    let call = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
    format!("{call}\n")
}

fn real(path: &Path) -> String {
    let real = <localixd_os::Native as localixd_os::Places>::real(path).unwrap();
    real.to_str().unwrap().to_owned()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn two_calls_sent_at_once_make_no_git_folder_between_them() {
    let (home, work) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let work = real(work.path());
    let (post, mailbox) = mpsc::channel(MAILBOX);
    let store = SqliteStore::open(&home.path().join("daemon.db")).unwrap();
    let mut adapters = Adapters::new(
        post.clone(),
        StoreLink::start(store, Queues::Kept),
        Logger::from_env(Some("off")),
    );
    adapters.serve_git(GitShell::new(home.path(), &BTreeMap::new()), None);
    let shell = tokio::spawn(async move {
        shell::run(Core::new(boot(7)), mailbox, &mut adapters).await;
        adapters.flush().await;
    });
    let (daemon, client) = duplex(1 << 20);
    let (read, write) = split(daemon);
    let accepted = Accepted {
        lines: localixd_transport::over(read, write, 32 << 20),
        grant: DeviceGrant::owner(),
        ends_daemon: false,
        revoke: None,
        regranted: None,
        listener: false,
    };
    post.send(Mail::Open(accepted)).await.unwrap();
    let (read, mut write) = split(client);
    let mut lines = BufReader::new(read).lines();
    let meta = localixd_contracts::meta::advertisement();
    let info = json!({ "name": "fast", "version": "0" });
    let init = json!({ "protocolVersion": 2, "capabilities": { "_meta": meta }, "info": info });
    let init = call(0, "initialize", &init);
    write.write_all(init.as_bytes()).await.unwrap();
    for pair in 0..50 {
        let root = format!("{work}/{pair}");
        std::fs::create_dir_all(format!("{root}/in")).unwrap();
        let inner = real(Path::new(&format!("{root}/in")));
        let first = json!({ "root": root, "path": "in/objects" });
        let second = json!({ "root": inner, "path": "refs" });
        let both = call(1, "_ai.localix/files/mkdir", &first)
            + &call(2, "_ai.localix/files/mkdir", &second);
        write.write_all(both.as_bytes()).await.unwrap();
        let mut answers = Vec::new();
        while answers.len() < 2 {
            let line = tokio::time::timeout(Duration::from_secs(20), lines.next_line());
            let line = line.await.expect("an answer in time").unwrap();
            let answer: Value = serde_json::from_str(&line.expect("the connection ended")).unwrap();
            if answer["id"].as_u64().is_some_and(|id| id > 0) {
                answers.push(answer["error"]["data"]["kind"].clone());
            }
        }
        answers.sort_by_key(Value::is_null);
        assert_eq!(answers, [json!("outside"), Value::Null], "one is refused");
    }
    post.send(Mail::Input(Input::Shutdown)).await.unwrap();
    drop((post, write));
    shell.await.unwrap();
}
