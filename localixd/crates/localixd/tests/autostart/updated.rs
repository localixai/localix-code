//! The daemon `serve --detach` started, updated under it as an install does (the link it was started
//! through pointed at another file): with no client on this machine to start the next one, it runs
//! the new file itself, at once when idle and after the turn in flight, so a computer reached from
//! other devices is not left without a daemon.

use std::path::{Path, PathBuf};
use std::time::Duration;

use localixd_conformance::Home;
use serde_json::json;

use super::fixture::{Client, Stopper, WITHIN, daemon_log, localixd_at, serve_pid};

/// How many times a case points the link again, and how long it waits each time: the machine's
/// watch arms a moment after `serve` asks for it, and a change before that is not heard.
const TRIES: u32 = 10;
const HEARD_WITHIN: Duration = Duration::from_secs(2);

/// The program of `home` through a link, as an install leaves it.
fn linked(home: &Home) -> PathBuf {
    let link = home.bin().join("localixd");
    point(&link, "first");
    link
}

/// Points `link` at a new file of the program named after `name`, in one step.
fn point(link: &Path, name: &str) {
    let built = Path::new(env!("CARGO_BIN_EXE_localixd"));
    let target = link.with_file_name(format!("localixd-{name}"));
    if std::fs::hard_link(built, &target).is_err() {
        std::fs::copy(built, &target).unwrap();
    }
    let next = link.with_extension("next");
    std::os::unix::fs::symlink(&target, &next).unwrap();
    std::fs::rename(&next, link).unwrap();
}

/// Waits until the daemon's log holds `event` `times`; whether it did in time.
async fn logged(home: &Home, event: &str, times: usize, within: Duration) -> bool {
    let event = format!("\"event\":\"{event}\"");
    let seen = async {
        while daemon_log(home).matches(&event).count() < times {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(within, seen).await.is_ok()
}

/// Points `link` at a new file until the daemon has heard of it.
async fn update(home: &Home, link: &Path) {
    for tried in 0..TRIES {
        point(link, &format!("next-{tried}"));
        if logged(home, "daemon.retiring", 1, HEARD_WITHIN).await {
            return;
        }
    }
    panic!("the update was not heard: {}", daemon_log(home));
}

/// `serve --detach` of `link` said this.
async fn detached(home: &Home, link: &Path) -> String {
    let mut asked = localixd_at(link, home, &["serve", "--detach"]);
    let said = asked.output().await.unwrap();
    assert!(said.status.success(), "{said:?}");
    String::from_utf8(said.stdout).unwrap()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_idle_detached_serve_runs_its_new_file_itself() {
    let home = Home::new();
    let _serve = Stopper(&home);
    let link = linked(&home);
    assert!(detached(&home, &link).await.contains("serving on"));
    update(&home, &link).await;
    // Nothing here starts one: the install's `serve --detach` may have found the old one still there.
    assert!(
        logged(&home, "socket.listening", 2, WITHIN).await,
        "no daemon after the update: {}",
        daemon_log(&home)
    );
    let mut client = Client::start(localixd_at(&link, &home, &["acp"]), &home, "acp");
    client.initialize().await;
    assert!(client.leave().await.success());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_detached_serve_updated_mid_turn_runs_its_new_file_after_the_turn() {
    let home = Home::new();
    let _serve = Stopper(&home);
    let link = linked(&home);
    detached(&home, &link).await;
    let pid = serve_pid(&home);
    let mut client = Client::start(localixd_at(&link, &home, &["acp"]), &home, "acp");
    client.initialize().await;
    let id = super::session(&mut client, &home).await;
    let prompt = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "slow 50 100" }] });
    client.call("session/prompt", prompt).await;
    update(&home, &link).await;
    assert!(detached(&home, &link).await.contains("already running"));
    client.idle().await;
    assert!(client.said("49 "), "the turn ran to its end");
    assert!(client.wait().await.success(), "{}", client.logged());
    assert!(
        logged(&home, "socket.listening", 2, WITHIN).await,
        "no daemon after the turn: {}",
        daemon_log(&home)
    );
    assert_eq!(serve_pid(&home), pid, "in its own process");
}
