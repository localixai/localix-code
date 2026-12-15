//! `localixd acp` reaching a `serve` older than itself (a machine whose daemon was updated while
//! the `serve` an older file started still holds the folder): the bridge ends that `serve` as
//! `localixd stop` does, starts its own and carries the client's `initialize` to it, so the client
//! reads this build's answer alone. A newer `serve` is left alone, and so is an older one whose
//! pid is unknown: nothing is signalled that the claim did not name. And the update's own way,
//! a `serve` started through a link retiring when the link is pointed elsewhere (`link`).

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
use stand_in::{OldServe, Says};

/// Not a case: the old `serve` itself when this program is run again as one (`stand_in`).
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn stand_in_old_serve() {
    stand_in::serve_when_asked().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn acp_replaces_an_older_serve_and_the_client_reads_this_builds_answer() {
    let home = Home::new();
    let _serve = Stopper(&home);
    let mut old = OldServe::start(home.path(), &Says::Nothing, true).await;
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

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn acp_leaves_a_newer_serve_alone() {
    let home = Home::new();
    let _serve = Stopper(&home);
    let mut newer = OldServe::start(home.path(), &Says::Version("99.0.0"), true).await;
    let mut client = Client::start(localixd(&home, &["acp"]), &home, "acp");
    let initialized = client.initialize().await;
    assert_eq!(
        initialized["_meta"]["ai.localix/daemon"]["version"],
        "99.0.0"
    );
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
async fn acp_never_signals_an_older_serve_whose_pid_is_unknown() {
    let home = Home::new();
    let _serve = Stopper(&home);
    let mut old = OldServe::start(home.path(), &Says::Nothing, false).await;
    let mut client = Client::start(localixd(&home, &["acp"]), &home, "acp");
    let initialized = client.initialize().await;
    assert!(
        initialized["_meta"]["ai.localix/daemon"].is_null(),
        "the old answer, carried as before: {initialized}"
    );
    assert!(old.runs(), "nothing was signalled");
    let logged = client.logged();
    assert!(logged.contains("\"serve.older\""), "{logged}");
    assert!(logged.contains("\"serve.kept\""), "{logged}");
    assert!(client.leave().await.success());
}
