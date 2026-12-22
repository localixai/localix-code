//! The changes a device has waiting behind another in the same folder, in one inside it or in one
//! above it go with its access: revoked, or refused `files.write` there, none of them is made. A
//! connection that merely closed keeps its own: a page shut right after a save loses nothing. A
//! change waits a minute at most, and one still running past its own is answered while the others
//! go on waiting for its end.

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use localixd_contracts::ext::files::FilesWriteResult;
use localixd_contracts::frame::{AskId, ReqId};
use localixd_contracts::wire::SafeInt;
use localixd_core::{ConnId, Effect, FilesDone, Input, ReadAnswer, ReadCall};
use serde_json::json;

use crate::fixture::Daemon;
use crate::grants::{chat, owner};
use crate::refused;

/// A device that writes files in `folder`.
fn writer(folder: &str) -> DeviceGrant {
    let mut grant = chat(Some(vec![folder.to_owned()]), None);
    grant.decisions = (grant.decisions).with(Capability::FilesWrite, Decision::Allow);
    grant
}

/// The writes the shell was asked to make since, taken.
fn asked(daemon: &mut Daemon) -> Vec<AskId> {
    let mut asked = Vec::new();
    daemon.sent.retain(|effect| {
        if let Effect::Read(ask, ReadCall::Files(_)) = effect {
            asked.push(*ask);
            return false;
        }
        true
    });
    asked
}

/// A phone's three writes of one file: the first in flight, two behind it.
fn three_writes(daemon: &mut Daemon) -> (ConnId, AskId, [ReqId; 2]) {
    let work = daemon.work();
    let phone = daemon.client(writer(&work));
    let mut write = || {
        let params = json!({ "root": work, "path": "a.txt", "text": "x", "base": null });
        daemon.send(phone, "_ai.localix/files/write", params)
    };
    let (_, second, third) = (write(), write(), write());
    let sent = asked(daemon);
    assert_eq!(sent.len(), 1, "one write of a file at a time");
    (phone, sent[0], [second, third])
}

/// The shell made the write of `ask`; the writes it is asked for then.
fn made(daemon: &mut Daemon, ask: AskId) -> Vec<AskId> {
    let written = FilesWriteResult {
        hash: "h".to_owned(),
        size: SafeInt::try_from(1_i64).unwrap(),
        meta: None,
    };
    let answer = ReadAnswer::Files(Ok(FilesDone::Written(written)));
    daemon.feed(Input::Read(ask, answer));
    asked(daemon)
}

#[test]
fn a_revoked_devices_waiting_writes_are_not_made() {
    let mut daemon = Daemon::new();
    let (phone, first, _) = three_writes(&mut daemon);
    daemon.regrant(vec![owner()]);
    assert!(daemon.closed(phone));
    assert_eq!(made(&mut daemon, first), Vec::new());
}

#[test]
fn a_device_gone_before_it_was_revoked_has_none_made_either() {
    let mut daemon = Daemon::new();
    let (phone, first, _) = three_writes(&mut daemon);
    daemon.close(phone);
    daemon.regrant(vec![owner()]);
    assert_eq!(made(&mut daemon, first), Vec::new());
}

#[test]
fn a_device_that_may_no_longer_write_there_is_told_so_of_each() {
    for narrowed in [chat(None, None), writer("/home/me/other")] {
        let mut daemon = Daemon::new();
        let (phone, first, waiting) = three_writes(&mut daemon);
        daemon.regrant(vec![owner(), narrowed]);
        for req in waiting {
            let error = daemon.outcome(phone, req).unwrap_err();
            assert_eq!(error["code"], -32003, "{error}");
            assert_eq!(refused(&error), ("not-granted", "files.write"));
        }
        assert_eq!(made(&mut daemon, first), Vec::new());
    }
}

#[test]
fn a_device_that_still_may_or_only_left_has_its_writes_made() {
    let mut daemon = Daemon::new();
    let (phone, first, _) = three_writes(&mut daemon);
    let grant = writer(&daemon.work());
    daemon.regrant(vec![owner(), grant]);
    let next = made(&mut daemon, first);
    assert_eq!(next.len(), 1);
    daemon.close(phone);
    assert_eq!(made(&mut daemon, next[0]).len(), 1, "its last save is made");
}

/// A phone's long copy in its folder, in flight, and behind it a write of another file, a folder
/// made and an entry moved, there and in a folder inside.
fn behind_a_copy(daemon: &mut Daemon) -> (ConnId, AskId, Vec<ReqId>) {
    let (work, within) = (daemon.work(), format!("{}/in", daemon.work()));
    let phone = daemon.client(writer(&work));
    let copy = json!({ "root": work, "from": "big", "to": "again" });
    daemon.send(phone, "_ai.localix/files/copy", copy);
    let mut waiting = Vec::new();
    for root in [&work, &within] {
        for (method, params) in [
            (
                "write",
                json!({ "path": "b.txt", "text": "x", "base": null }),
            ),
            ("mkdir", json!({ "path": "made" })),
            ("rename", json!({ "from": "b.txt", "to": "c.txt" })),
        ] {
            let mut params = params;
            params["root"] = json!(root);
            waiting.push(daemon.send(phone, &format!("_ai.localix/files/{method}"), params));
        }
    }
    let sent = asked(daemon);
    assert_eq!(sent.len(), 1, "one change of a folder at a time");
    (phone, sent[0], waiting)
}

/// The shell ended the change of `ask`; the changes it is asked for then.
fn ended(daemon: &mut Daemon, ask: AskId) -> Vec<AskId> {
    let answer = ReadAnswer::Files(Ok(FilesDone::Changed));
    daemon.feed(Input::Read(ask, answer));
    asked(daemon)
}

#[test]
fn whatever_waits_behind_a_copy_goes_with_its_devices_access() {
    let mut daemon = Daemon::new();
    let (phone, copy, _) = behind_a_copy(&mut daemon);
    daemon.regrant(vec![owner()]);
    assert!(daemon.closed(phone));
    assert_eq!(ended(&mut daemon, copy), Vec::new());

    for narrowed in [chat(None, None), writer("/home/me/other")] {
        let mut daemon = Daemon::new();
        let (phone, copy, waiting) = behind_a_copy(&mut daemon);
        daemon.regrant(vec![owner(), narrowed]);
        for req in waiting {
            let error = daemon.outcome(phone, req).unwrap_err();
            assert_eq!(error["code"], -32003, "{error}");
            assert_eq!(refused(&error), ("not-granted", "files.write"));
        }
        assert_eq!(ended(&mut daemon, copy), Vec::new());
    }
}

/// Past its minute the copy is answered failed, but it may still run: what waits is not made yet,
/// goes with its device's access, and is answered once it has waited a minute itself.
#[test]
fn a_change_past_its_minute_is_answered_and_the_others_wait_for_its_end() {
    let mut daemon = Daemon::new();
    let (phone, copy, waiting) = behind_a_copy(&mut daemon);
    daemon.wait(30_000);
    let late = json!({ "root": daemon.work(), "path": "late" });
    let late = daemon.send(phone, "_ai.localix/files/mkdir", late);
    daemon.wait(30_000);
    assert_eq!(asked(&mut daemon), Vec::new(), "it has not ended");
    for req in waiting {
        let error = daemon.outcome(phone, req).unwrap_err();
        assert_eq!(error["code"], -32603, "{error}");
    }
    assert_eq!(daemon.outcome(phone, late), Ok(json!(null)), "it waits");
    assert_eq!(ended(&mut daemon, copy).len(), 1, "the one that waits goes");
}

#[test]
fn a_change_waiting_behind_one_past_its_minute_goes_with_its_devices_access() {
    let mut daemon = Daemon::new();
    let (phone, copy, _) = behind_a_copy(&mut daemon);
    daemon.wait(30_000);
    let late = json!({ "root": daemon.work(), "path": "late" });
    daemon.send(phone, "_ai.localix/files/mkdir", late);
    daemon.wait(30_000);
    daemon.regrant(vec![owner()]);
    assert_eq!(ended(&mut daemon, copy), Vec::new());
}
