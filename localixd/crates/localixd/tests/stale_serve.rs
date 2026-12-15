//! `localixd acp` reaching a `serve` older than itself (a machine whose daemon was updated while
//! the `serve` an older file started still holds the folder). One that says it holds no turn and
//! no terminal is ended as `localixd stop` does, this build's started and the client's
//! `initialize` carried to it, so the client reads this build's answer alone. One that holds a
//! turn or a terminal, or cannot say, is kept, and the client reads its answer with
//! `ai.localix/outdated` saying so; so is an older one whose pid is unknown: nothing is signalled
//! that the claim did not name. A newer `serve` is left alone. And the update's own way, a
//! `serve` started through a link retiring when the link is pointed elsewhere (`link`).

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

#[path = "autostart/fixture.rs"]
#[expect(
    dead_code,
    reason = "the auto-start cases' fixture, of which these use a part"
)]
mod fixture;

#[path = "stale_serve/stand_in.rs"]
mod stand_in;

#[cfg(unix)]
#[path = "stale_serve/link.rs"]
mod link;

use fixture::{Client, Stopper, localixd, serve_pid};
use localixd_conformance::Home;
use serde_json::Value;
use stand_in::{Holds, OldServe, Says};

/// Not a case: the old `serve` itself when this program is run again as one (`stand_in`).
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn stand_in_old_serve() {
    stand_in::serve_when_asked().await;
}

/// An older version than any build's.
const OLD: &str = "0.0.1";

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn acp_replaces_an_idle_older_serve_and_the_client_reads_this_builds_answer() {
    let home = Home::new();
    let _serve = Stopper(&home);
    let mut old = OldServe::start(home.path(), &Says::Version(OLD), Holds::Nothing, true).await;
    let old_pid = old.pid();
    let mut client = Client::start(localixd(&home, &["acp"]), &home, "acp");
    let initialized = client.initialize().await;
    let daemon = &initialized["_meta"]["ai.localix/daemon"];
    assert_eq!(
        daemon["version"],
        env!("CARGO_PKG_VERSION"),
        "{initialized}"
    );
    assert_eq!(daemon["harnesses"][0]["id"], "fake", "{initialized}");
    assert!(initialized["_meta"]["ai.localix/outdated"].is_null());
    assert!(old.ended().await, "the older serve was ended");
    let pid = serve_pid(&home).expect("the new serve wrote its pid");
    assert_ne!(pid, old_pid, "{}", client.logged());
    let logged = client.logged();
    assert!(logged.contains("\"serve.older\""), "{logged}");
    assert!(logged.contains("\"serve.replaced\""), "{logged}");
    // The session goes on with the new serve.
    let new = serde_json::json!({ "cwd": home.work(), "mcpServers": [] });
    client.call("session/new", new).await;
    assert!(client.leave().await.success());
}

/// The `ai.localix/outdated` a client read of an older `serve` that was kept.
async fn kept(says: &Says, holds: Holds, writes_pid: bool) -> Value {
    let home = Home::new();
    let _serve = Stopper(&home);
    let mut old = OldServe::start(home.path(), says, holds, writes_pid).await;
    let mut client = Client::start(localixd(&home, &["acp"]), &home, "acp");
    let initialized = client.initialize().await;
    assert!(
        initialized["_meta"]["ai.localix/daemon"]["version"] != env!("CARGO_PKG_VERSION"),
        "the old answer, carried: {initialized}"
    );
    assert!(old.runs(), "nothing was signalled");
    if writes_pid {
        assert_eq!(serve_pid(&home), Some(old.pid()), "it keeps the folder");
    }
    let logged = client.logged();
    assert!(logged.contains("\"serve.older\""), "{logged}");
    assert!(logged.contains("\"serve.kept\""), "{logged}");
    assert!(client.leave().await.success());
    initialized["_meta"]["ai.localix/outdated"].clone()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn acp_keeps_an_older_serve_with_a_turn_or_a_terminal_and_says_so() {
    for holds in [Holds::Turn, Holds::Terminal] {
        let outdated = kept(&Says::Version(OLD), holds, true).await;
        let said = serde_json::json!({
            "serveVersion": OLD, "acpVersion": env!("CARGO_PKG_VERSION"), "idle": "no" });
        assert_eq!(outdated, said);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn acp_keeps_an_older_serve_that_cannot_say_what_it_holds_and_says_so() {
    for says in [Says::Nothing, Says::Version(OLD)] {
        let outdated = kept(&says, Holds::Unsaid, true).await;
        assert_eq!(outdated["idle"], "unknown", "{outdated}");
        assert_eq!(outdated["acpVersion"], env!("CARGO_PKG_VERSION"));
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn acp_leaves_a_newer_serve_alone() {
    let home = Home::new();
    let _serve = Stopper(&home);
    let says = Says::Version("99.0.0");
    let mut newer = OldServe::start(home.path(), &says, Holds::Turn, true).await;
    let mut client = Client::start(localixd(&home, &["acp"]), &home, "acp");
    let initialized = client.initialize().await;
    assert_eq!(
        initialized["_meta"]["ai.localix/daemon"]["version"],
        "99.0.0"
    );
    assert!(initialized["_meta"]["ai.localix/outdated"].is_null());
    assert!(newer.runs());
    assert_eq!(serve_pid(&home), Some(newer.pid()));
    assert!(
        !client.logged().contains("\"serve.older\""),
        "{}",
        client.logged()
    );
    assert!(client.leave().await.success());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn acp_never_signals_an_idle_older_serve_whose_pid_is_unknown() {
    let outdated = kept(&Says::Version(OLD), Holds::Nothing, false).await;
    assert_eq!(outdated["idle"], "yes", "{outdated}");
}
