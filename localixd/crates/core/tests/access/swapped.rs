//! A call works in the folder it was allowed in: the gate reads a folder's real path and decides,
//! the family reads it again as it starts, and a folder that leads elsewhere by then is refused.

use localixd_core::{Effect, ReadCall, TerminalCall};
use serde_json::{Value, json};

use localixd_contracts::access::{Capability, Decision, DeviceGrant};

use crate::fixture::Daemon;
use crate::grants::chat;

/// A device that chats and opens the person's shell in the work folder.
fn phone(work: &str) -> DeviceGrant {
    let mut grant = chat(Some(vec![work.to_owned()]), None);
    let shell = Capability::TerminalsShell;
    grant.decisions = grant.decisions.with(shell, Decision::Allow);
    grant
}

/// The folders the calls let through work in, taken: a files call's root, git's, a terminal's.
fn worked_in(daemon: &mut Daemon) -> Vec<String> {
    let sent = std::mem::take(&mut daemon.sent);
    (sent.into_iter())
        .filter_map(|effect| {
            if let Effect::Read(_, ReadCall::Files(call)) = effect {
                Some(call.root)
            } else if let Effect::Git(_, call) = effect {
                Some(call.root.as_str().to_owned())
            } else if let Effect::Terminal(TerminalCall::Open(open)) = effect {
                Some(open.cwd)
            } else {
                None
            }
        })
        .collect()
}

/// The calls that name a folder, each naming `folder`.
fn calls(folder: &str) -> Vec<(&'static str, Value)> {
    let shell = json!({ "kind": "shell" });
    vec![
        (
            "_ai.localix/files/list",
            json!({ "root": folder, "path": "" }),
        ),
        ("_ai.localix/files/watch", json!({ "root": folder })),
        ("_ai.localix/git/status", json!({ "root": folder })),
        (
            "_ai.localix/terminals/open",
            json!({ "source": shell, "cwd": folder, "cols": 80, "rows": 24 }),
        ),
        ("session/new", json!({ "cwd": folder, "mcpServers": [] })),
        ("session/options", json!({ "cwd": folder })),
    ]
}

#[test]
fn a_folder_that_leads_elsewhere_once_it_was_decided_is_refused() {
    for (method, params) in calls("/home/me/work/a") {
        let mut daemon = Daemon::new();
        let work = daemon.work();
        let conn = daemon.client(phone(&work));
        daemon
            .links
            .swap_once_read(&format!("{work}/a"), "/elsewhere");
        let req = daemon.send(conn, method, params);
        let refused = daemon.outcome(conn, req);
        assert_eq!(worked_in(&mut daemon), Vec::<String>::new(), "{method}");
        let error = refused.expect_err(method);
        assert_eq!(error["code"], -32602, "{method}: {error}");
        assert_eq!(error["data"]["cwd"], "/home/me/work/a", "{method}: {error}");
        assert_eq!(daemon.spawned(), 0, "{method}");
    }
}

#[test]
fn a_link_that_stays_is_worked_in_by_where_it_leads() {
    for (method, params) in calls("/home/me/work/in") {
        let mut daemon = Daemon::new();
        let work = daemon.work();
        daemon.link(&format!("{work}/in"), &format!("{work}/app"));
        let conn = daemon.client(phone(&work));
        let req = daemon.send(conn, method, params);
        let ended = daemon.outcome(conn, req);
        assert!(ended.is_ok(), "{method}: {ended:?}");
        if !method.starts_with("session/") && method != "_ai.localix/files/watch" {
            let folders = worked_in(&mut daemon);
            assert_eq!(folders, [format!("{work}/app")], "{method}");
        }
    }
}
