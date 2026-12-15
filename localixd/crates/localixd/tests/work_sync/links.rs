//! A task's links on a running daemon: `local` links a terminal it opened in the project, `ci`
//! (no `terminals.shell`) sees the task without it and its own change keeps it, a terminal opened
//! in the other project is refused, and a task deleted leaves its terminal open.

use serde_json::{Value, json};

use super::create;
use super::rig::Rig;
use super::wire::Client;

/// A shell terminal `client` opened in `cwd`: its id.
async fn terminal(client: &mut Client, cwd: &str) -> Value {
    let open = json!({ "source": { "kind": "shell" }, "cwd": cwd, "cols": 80, "rows": 24 });
    client.result("_ai.localix/terminals/open", &open).await["terminalId"].clone()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_terminal_link_is_kept_seen_only_with_the_shell_and_never_closes_it() {
    let rig = Rig::start().await;
    let mut local = rig.local().await;
    let mut ci = rig.ci().await;
    let task = create(&mut local, "l-1", &rig.a, "Run the tests").await;
    let here = terminal(&mut local, &rig.a).await;
    let there = terminal(&mut local, &rig.b).await;
    let link = |id: &Value| json!({ "kind": "terminal", "terminalId": id });
    let add = |op: &str, revision: u64, links: Value| json!({ "operationId": op, "workId": task["workId"], "revision": revision, "addResources": links });
    let refused = local
        .call(
            "_ai.localix/work/update",
            &add("l-2", 1, json!([link(&there)])),
        )
        .await;
    assert_eq!(
        refused["error"]["code"], -32602,
        "a terminal of the other project: {refused}"
    );
    let file = json!({ "kind": "file", "path": "README.md" });
    let linked = local
        .result(
            "_ai.localix/work/update",
            &add("l-3", 1, json!([link(&here), file])),
        )
        .await;
    assert_eq!(linked["work"]["resources"], json!([link(&here), file]));

    let seen = ci
        .result("_ai.localix/work/get", &json!({ "workId": task["workId"] }))
        .await;
    assert_eq!(
        seen["work"]["resources"],
        json!([file]),
        "ci may not reach a shell: {seen}"
    );
    let rename = json!({ "operationId": "c-1", "workId": task["workId"], "revision": 2, "title": "Run them all" });
    ci.result("_ai.localix/work/update", &rename).await;
    let now = local
        .result("_ai.localix/work/get", &json!({ "workId": task["workId"] }))
        .await;
    assert_eq!(
        now["work"]["resources"],
        json!([link(&here), file]),
        "ci's change kept what it could not see"
    );

    rig.cli(&["devices", "allow", "ci", "sessions.delete"])
        .await;
    ci.told("_ai.localix/access/changed").await;
    let delete = json!({ "operationId": "c-2", "workId": task["workId"], "revision": 3 });
    ci.result("_ai.localix/work/delete", &delete).await;
    let listed = local.result("_ai.localix/terminals/list", &json!({})).await;
    let open = listed["terminals"]
        .as_array()
        .unwrap()
        .iter()
        .any(|t| t["terminalId"] == here);
    assert!(open, "the task's terminal stays open: {listed}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_terminal_link_is_hidden_everywhere_once_the_shell_is_revoked() {
    let rig = Rig::start().await;
    let mut local = rig.local().await;
    rig.cli(&["devices", "allow", "ci", "terminals.shell"])
        .await;
    let mut ci = rig.ci().await;
    let task = create(&mut local, "l-1", &rig.a, "Run the tests").await;
    let here = terminal(&mut local, &rig.a).await;
    let link = json!({ "kind": "terminal", "terminalId": here });
    let add = json!({ "operationId": "c-1", "workId": task["workId"], "revision": 1, "addResources": [link] });
    let linked = ci.result("_ai.localix/work/update", &add).await;
    assert_eq!(
        linked["work"]["resources"],
        json!([link]),
        "ci reaches the shell: it links it"
    );
    let start = ci
        .result("_ai.localix/work/list", &json!({ "root": rig.a }))
        .await["cursor"]
        .clone();

    rig.cli(&["devices", "deny", "ci", "terminals.shell"]).await;
    ci.told("_ai.localix/access/changed").await;
    let rename = json!({ "operationId": "l-2", "workId": task["workId"], "revision": 2, "title": "Run them all" });
    local.result("_ai.localix/work/update", &rename).await;
    let id = json!({ "workId": task["workId"] });
    let get = ci.result("_ai.localix/work/get", &id).await;
    let listed = ci
        .result("_ai.localix/work/list", &json!({ "root": rig.a }))
        .await;
    let exported = ci
        .result("_ai.localix/work/export", &json!({ "root": rig.a }))
        .await;
    let one = ci.result("_ai.localix/work/export", &id).await;
    let since = ci
        .result(
            "_ai.localix/work/since",
            &json!({ "cursor": listed["cursor"] }),
        )
        .await;
    let old = ci
        .result("_ai.localix/work/since", &json!({ "cursor": start }))
        .await;
    assert_eq!(
        old["reset"], true,
        "a cursor from before the grant changed: {old}"
    );
    for (what, said) in [
        ("get", &get),
        ("list", &listed),
        ("export", &exported),
        ("export one", &one),
        ("since", &since),
    ] {
        assert!(
            !said.to_string().contains(here.as_str().unwrap()),
            "{what} shows the terminal: {said}"
        );
    }
    assert_eq!(
        get["work"]["title"], "Run them all",
        "the task itself still reads"
    );
    let again = ci.call("_ai.localix/work/update", &add).await;
    assert!(
        !again.to_string().contains(here.as_str().unwrap()),
        "its receipt shows it no more: {again}"
    );
    let now = local.result("_ai.localix/work/get", &id).await;
    assert_eq!(
        now["work"]["resources"],
        json!([link]),
        "the link itself stays"
    );
}
