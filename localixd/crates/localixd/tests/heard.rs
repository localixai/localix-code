//! A voice heard by the daemon as a person runs it: `serve` in a process of its own, a client on its
//! socket, a real sentence and the real models, put into its folder as if they were brought. Runs
//! where `scripts/voice-files` brought them, and says that it was left out where it did not. The
//! log, at its fullest, holds none of what was said (S7).

#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing,
    clippy::print_stderr,
    reason = "test code: a broken fixture is the test's failure"
)]

#[path = "work_sync/wire.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod wire;

use std::collections::BTreeMap;
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use localixd_conformance::Home;
use serde_json::{Value, json};
use wire::Client;

/// Far longer than any answer takes: a failure is a missing answer, never a slow machine.
const WITHIN: Duration = Duration::from_secs(60);

/// Each file of the pack `en-ru-uk` and of those every pack needs, with its digest in the list.
fn needed() -> BTreeMap<String, Value> {
    let list: Value = serde_json::from_str(localixd::voice::LIST).unwrap();
    let shared = list["shared"].as_array().unwrap().iter();
    let shared = shared.map(|it| (it["file"].as_str().unwrap().to_owned(), &it["sha256"]));
    let packs = list["packs"].as_array().unwrap().iter();
    let pack = packs.filter(|it| it["id"] == "en-ru-uk");
    let pack = pack.map(|it| ("en-ru-uk.tzf".to_owned(), &it["sha256"]));
    let all = shared.chain(pack);
    all.map(|(name, digest)| (name, digest.clone())).collect()
}

/// Puts the files into the daemon's folder as its keeper would have.
fn put(files: &Path, into: &Path) {
    std::fs::create_dir(into).unwrap();
    let needed = needed();
    for name in needed.keys() {
        std::fs::copy(files.join(name), into.join(name)).unwrap();
    }
    let kept = json!({ "files": needed, "languages": ["en", "ru"] });
    std::fs::write(into.join("kept.json"), kept.to_string()).unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_sentence_is_heard_by_the_daemon_itself_and_never_logged() {
    let files = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/voice-files");
    if !files.join("en-ru-uk.tzf").is_file() {
        eprintln!("left out: no models here (scripts/voice-files brings them)");
        return;
    }
    let home = Home::new();
    put(&files, &home.path().join("voice"));
    let log = home.path().join("daemon.log");
    let mut serve = tokio::process::Command::new(env!("CARGO_BIN_EXE_localixd"));
    let mut serve = serve
        .arg("serve")
        .env("LOCALIXD_HOME", home.path())
        .env("LOCALIXD_LOG", "debug")
        .env("LOCALIXD_LOG_FILE", &log)
        .env("LOCALIXD_REGISTRY_URL", "file:///nonexistent/registry.json")
        .stdin(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .unwrap();
    let socket = home.path().join("daemon.sock");
    let listens = async {
        while std::os::unix::net::UnixStream::connect(&socket).is_err() {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(WITHIN, listens).await.unwrap();
    let mut me = Client::local(&socket).await;
    let state = me.result("_ai.localix/voice/read", &json!({})).await;
    assert_eq!(state["engine"], json!({ "at": "ready" }));
    assert_eq!(state["languages"], json!(["en", "ru"]));
    let start = json!({ "source": "client", "phrases": ["TypeScript"] });
    let begun = me.result("_ai.localix/voice/start", &start).await;
    let voice = &begun["voice"];
    for part in std::fs::read(files.join("ru.pcm")).unwrap().chunks(3_200) {
        let data = localixd_contracts::wire::base64::encode(part);
        let audio = json!({ "voice": voice, "data": data });
        me.note("_ai.localix/voice/audio", &audio).await;
    }
    let finish = json!({ "voice": voice });
    let finished = me.result("_ai.localix/voice/finish", &finish).await;
    assert_eq!(finished["language"], "ru");
    let text = finished["text"].as_str().unwrap();
    assert!(text.starts_with("Привет, добавь, пожалуйста"), "{text}");
    drop(me);
    localixd_conformance::ending::ask_to_end(serve.id().unwrap()).unwrap();
    let ended = tokio::time::timeout(WITHIN, serve.wait()).await;
    ended.unwrap().unwrap();
    let log = std::fs::read_to_string(&log).unwrap();
    assert!(log.contains("voice.started"), "{log}");
    for word in ["Привет", "добавь", "TypeScript"] {
        assert!(!log.contains(word), "S7: {word} is in the log");
    }
}
