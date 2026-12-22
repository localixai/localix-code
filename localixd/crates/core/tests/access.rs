//! Access through the whole core, its grants, its asks and its guards: a device's grant decides
//! each call before its family runs, an ask is put to the managers and the call held until one
//! answers, and what a request may ask of this machine is checked first. Each test's doc says the
//! behaviour it holds; the properties of the gate, the guard and the boundary are in
//! `access/props.rs`.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

#[path = "access/asks.rs"]
mod asks;
#[path = "access/fixture.rs"]
mod fixture;
#[path = "access/grants.rs"]
mod grants;
#[path = "access/links.rs"]
mod links;
#[path = "access/models.rs"]
mod models;
#[path = "access/ordered.rs"]
mod ordered;
#[path = "access/program.rs"]
mod program;
#[path = "access/props.rs"]
mod props;
#[path = "access/queued.rs"]
mod queued;
#[path = "access/swapped.rs"]
mod swapped;
#[path = "access/unread.rs"]
mod unread;

use fixture::Daemon;
use grants::{chat, device, owner};
use localixd_contracts::access::{Capability, Decision};
use serde_json::json;

pub(crate) fn refused(error: &serde_json::Value) -> (&str, &str) {
    (
        error["data"]["reason"].as_str().unwrap_or_default(),
        error["data"]["capability"].as_str().unwrap_or_default(),
    )
}

/// "a viewer lists and resumes, and may not prompt": nor start a session.
#[test]
fn a_viewer_may_not_start_a_session() {
    let mut daemon = Daemon::new();
    let tv = daemon.client(device(
        &[(Capability::SessionsRead, Decision::Allow)],
        None,
        None,
    ));
    let error = daemon.new_session(tv, &daemon.work(), None).unwrap_err();
    assert_eq!(error["code"], -32003);
    assert_eq!(refused(&error), ("not-granted", "sessions.start"));
    assert_eq!(
        error["message"],
        "this device may not do that (sessions.start)"
    );
    assert!(daemon.spawned() == 0, "nothing reaches a harness");
}

/// "folders: no session starts outside them".
#[test]
fn no_session_starts_outside_the_devices_folders() {
    let mut daemon = Daemon::new();
    let work = daemon.work();
    let phone = daemon.client(chat(Some(vec![work.clone()]), None));
    let error = daemon.new_session(phone, "/elsewhere", None).unwrap_err();
    assert_eq!(refused(&error), ("not-granted", "sessions.start"));
    let climbs = format!("{work}/../elsewhere");
    let error = daemon.new_session(phone, &climbs, None).unwrap_err();
    assert_eq!(refused(&error), ("not-granted", "sessions.start"));
    assert!(
        daemon
            .new_session(phone, &format!("{work}/app"), None)
            .is_ok()
    );
}

/// A link inside a granted folder that points outside it is decided by where it points (S2):
/// the gate reads the folder's real path first, so the link is no way out of the grant.
#[test]
fn a_link_out_of_a_granted_folder_is_refused() {
    let mut daemon = Daemon::new();
    let work = daemon.work();
    daemon.link(&format!("{work}/out"), "/elsewhere");
    daemon.link(&format!("{work}/in"), &format!("{work}/app"));
    let phone = daemon.client(chat(Some(vec![work.clone()]), None));
    let error = daemon
        .new_session(phone, &format!("{work}/out/deeper"), None)
        .unwrap_err();
    assert_eq!(refused(&error), ("not-granted", "sessions.start"));
    assert!(
        daemon
            .new_session(phone, &format!("{work}/in"), None)
            .is_ok()
    );
    assert!(
        daemon.spawned() == 1,
        "only the link that stays inside reaches a harness"
    );
}

/// "the daemon's own folder is no session's": nor is a link that points into it, whatever the
/// grant (the owner's included).
#[test]
fn a_link_into_the_daemons_own_folder_is_refused() {
    let own = "/home/me/.localixd";
    let settings = localixd_core::access::Settings {
        home: Some(own.to_owned()),
        ..localixd_core::access::Settings::default()
    };
    let mut daemon = Daemon::with(settings);
    let work = daemon.work();
    daemon.link(&format!("{work}/back"), own);
    let laptop = daemon.client(owner());
    let asked = [
        (own.to_owned(), own.to_owned()),
        (format!("{own}/logs"), format!("{own}/logs")),
        (format!("{work}/back/logs"), format!("{own}/logs")),
    ];
    for (folder, real) in asked {
        let error = daemon.new_session(laptop, &folder, None).unwrap_err();
        assert_eq!(error["code"], -32602, "{folder}: {error}");
        assert_eq!(
            error["data"]["folder"], real,
            "{folder}: refused by its real path"
        );
    }
    assert!(daemon.spawned() == 0, "nothing reaches a harness");
}

/// "a revoked device is refused and let go": `access.toml` changed, a device it still lets in
/// takes its new grant at its next call, and one it no longer lets in is closed and left.
#[test]
fn a_changed_grant_counts_at_once_and_a_revoked_device_is_let_go() {
    let mut daemon = Daemon::new();
    let work = daemon.work();
    let laptop = daemon.client(owner());
    let phone = daemon.client(chat(None, None));
    assert!(daemon.new_session(phone, &work, None).is_ok());
    daemon.regrant(vec![owner(), chat(None, Some(vec!["beta"]))]);
    assert!(!daemon.closed(phone) && !daemon.closed(laptop));
    let error = daemon.new_session(phone, &work, None).unwrap_err();
    assert_eq!(refused(&error), ("not-granted", "sessions.start"));
    daemon.regrant(vec![owner()]);
    assert!(daemon.closed(phone), "the phone is closed");
    assert!(!daemon.closed(laptop), "the laptop stays");
    // A frame the closed connection still sends is answered nothing, and runs nothing.
    let spawned = daemon.spawned();
    let late = daemon.new_session(phone, &work, Some("beta"));
    assert_eq!(late, Ok(serde_json::Value::Null));
    assert_eq!(daemon.spawned(), spawned);
    assert!(daemon.new_session(laptop, &work, None).is_ok());
}

/// "harnesses: no session starts in another".
#[test]
fn no_session_starts_in_another_harness() {
    let mut daemon = Daemon::new();
    let phone = daemon.client(chat(None, Some(vec!["beta"])));
    let error = daemon.new_session(phone, &daemon.work(), None).unwrap_err();
    assert_eq!(refused(&error), ("not-granted", "sessions.start"));
    assert!(
        daemon
            .new_session(phone, &daemon.work(), Some("beta"))
            .is_ok()
    );
}

/// What a client names decides, never the default in its place: an id no harness may have is no
/// harness, told so to every device, and one nobody here has is not the device's.
#[test]
fn a_harness_named_wrong_is_never_the_default() {
    let mut daemon = Daemon::new();
    let phone = daemon.client(chat(None, Some(vec!["beta"])));
    let laptop = daemon.client(owner());
    let work = daemon.work();
    for conn in [phone, laptop] {
        let error = daemon
            .new_session(conn, &work, Some("No Such"))
            .unwrap_err();
        assert_eq!(error["code"], -32602);
        assert_eq!(error["data"]["harness"], "No Such");
    }
    let params = json!({ "cwd": work, "_meta": { "ai.localix/harness": { "id": "No Such" } } });
    let req = daemon.send(phone, "session/options", params);
    assert_eq!(daemon.outcome(phone, req).unwrap_err()["code"], -32602);
    let error = daemon
        .new_session(phone, &work, Some("unknown"))
        .unwrap_err();
    assert_eq!(refused(&error), ("not-granted", "sessions.start"));
    assert_eq!(daemon.spawned(), 0);
}

/// "a session works in an absolute folder that exists": a relative one is `-32602`, before any
/// harness hears of it, whatever the grant.
#[test]
fn a_relative_folder_is_invalid_params() {
    let mut daemon = Daemon::new();
    let laptop = daemon.client(owner());
    let error = daemon
        .new_session(laptop, "relative/folder", None)
        .unwrap_err();
    assert_eq!(error["code"], -32602);
    assert_eq!(
        error["message"],
        "Invalid params: the folder must be an absolute path"
    );
    assert_eq!(error["data"], json!({ "cwd": "relative/folder" }));
    assert_eq!(daemon.spawned(), 0);
}

/// "a device without mcp.local may not start programs here, but may name web servers", and "the
/// owner may name local servers".
#[test]
fn local_mcp_servers_need_mcp_local() {
    let mut daemon = Daemon::new();
    let phone = daemon.client(chat(None, None));
    let stdio = json!({ "type": "stdio", "name": "x", "command": "/bin/x", "args": [], "env": [] });
    let web =
        json!({ "type": "http", "name": "w", "url": "https://mcp.example.com/", "headers": [] });
    let loopback =
        json!({ "type": "http", "name": "l", "url": "http://[::1]:8080/", "headers": [] });
    for servers in [json!([web, stdio]), json!([loopback])] {
        let error = daemon
            .new_session_with(phone, &json!({ "mcpServers": servers }))
            .unwrap_err();
        assert_eq!(refused(&error), ("not-granted", "mcp.local"));
    }
    assert!(
        daemon
            .new_session_with(phone, &json!({ "mcpServers": [web] }))
            .is_ok()
    );
    let laptop = daemon.client(owner());
    assert!(
        daemon
            .new_session_with(laptop, &json!({ "mcpServers": [stdio] }))
            .is_ok()
    );
}

/// A server the client serves itself (`acp`) is neither started nor dialled here: a device
/// without mcp.local may name it, beside a web server, but not beside a local one.
#[test]
fn a_clients_own_mcp_server_needs_no_mcp_local() {
    let mut daemon = Daemon::new();
    let phone = daemon.client(chat(None, None));
    let own = json!({ "type": "acp", "name": "browser", "serverId": "srv-1" });
    let web =
        json!({ "type": "http", "name": "w", "url": "https://mcp.example.com/", "headers": [] });
    let stdio = json!({ "type": "stdio", "name": "x", "command": "/bin/x", "args": [], "env": [] });
    assert!(
        daemon
            .new_session_with(phone, &json!({ "mcpServers": [own, web] }))
            .is_ok()
    );
    let error = daemon
        .new_session_with(phone, &json!({ "mcpServers": [own, stdio] }))
        .unwrap_err();
    assert_eq!(refused(&error), ("not-granted", "mcp.local"));
}

/// A call on a session access does not know waits for the store's record, and is decided by its
/// folder.
#[test]
fn a_session_access_does_not_know_is_looked_up_in_the_store() {
    let mut daemon = Daemon::new();
    let phone = daemon.client(chat(Some(vec![daemon.work()]), None));
    let prompt = json!({ "sessionId": "s-old", "prompt": [{ "type": "text", "text": "hi" }] });
    let held = daemon.send(phone, "session/prompt", prompt);
    daemon.store_record("s-old", "/elsewhere", "alpha");
    let error = daemon.outcome(phone, held).unwrap_err();
    assert_eq!(refused(&error), ("not-granted", "sessions.prompt"));
}

/// Neither a store read failure nor a probe for an unknown session may poison `Access::places`
/// with an empty target that matches every restricted device (S1).
#[test]
fn store_failure_fails_closed_and_missing_session_is_never_cached() {
    use localixd_core::StoreAnswer;
    let mut daemon = Daemon::new();
    let phone = daemon.client(chat(Some(vec![daemon.work()]), None));

    // Store read failure fails closed with -32603 instead of letting the restricted device through.
    let err_prompt = json!({ "sessionId": "s-err", "prompt": [{ "type": "text", "text": "hi" }] });
    let held = daemon.send(phone, "session/prompt", err_prompt);
    daemon.store_answer("s-err", StoreAnswer::Failed("disk full".to_owned()));
    let error = daemon.outcome(phone, held).unwrap_err();
    assert_eq!(error["code"], -32603);

    // Pre-probing an unknown session returns None (not cached); once the session exists outside
    // the device's granted folder, access queries the store again and refuses it.
    let future = json!({ "sessionId": "s-future", "prompt": [{ "type": "text", "text": "hi" }] });
    let probe = daemon.send(phone, "session/prompt", future.clone());
    daemon.store_answer("s-future", StoreAnswer::Record(None));
    // Sessions family also queries the store and answers session-not-found.
    daemon.store_answer("s-future", StoreAnswer::Record(None));
    assert_eq!(daemon.outcome(phone, probe).unwrap_err()["code"], -32002);

    let second = daemon.send(phone, "session/prompt", future);
    daemon.store_record("s-future", "/elsewhere", "alpha");
    let error = daemon.outcome(phone, second).unwrap_err();
    assert_eq!(refused(&error), ("not-granted", "sessions.prompt"));
}
