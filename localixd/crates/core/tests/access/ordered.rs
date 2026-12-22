//! The changes one connection sends are made in the order it sent them where their folders overlap,
//! in whatever order this machine answers the reads of those folders: the gate's, which decides,
//! and the files family's as the call starts. One that is refused, whose folder is not there, or
//! that waits for the owner's answer holds none of those sent after it.

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use localixd_contracts::frame::AskId;
use localixd_core::{ConnId, Effect, FilesDone, FilesOp, FolderRead, Input, ReadAnswer, ReadCall};
use serde_json::json;

use crate::fixture::Daemon;
use crate::grants::{chat, owner};

/// A device that `decision` lets write files in the work folder and `/else`.
fn writer(decision: Decision) -> DeviceGrant {
    let folders = vec!["/home/me/work".to_owned(), "/else".to_owned()];
    let mut grant = chat(Some(folders), None);
    grant.decisions = (grant.decisions).with(Capability::FilesWrite, decision);
    grant
}

/// A daemon whose folder reads the test answers, and a phone that may write.
fn slow() -> (Daemon, ConnId) {
    let mut daemon = Daemon::new();
    let phone = daemon.client(writer(Decision::Allow));
    daemon.slow = true;
    (daemon, phone)
}

/// `path` renamed in `root`; the read of the root that the gate waits for.
fn rename(daemon: &mut Daemon, conn: ConnId, root: &str, path: &str) -> AskId {
    let params = json!({ "root": root, "from": path, "to": format!("{path}.new") });
    daemon.send(conn, "_ai.localix/files/rename", params);
    read(daemon).expect("its folder is read")
}

/// The folder read asked for since, taken.
fn read(daemon: &mut Daemon) -> Option<AskId> {
    let at = (daemon.sent.iter())
        .position(|effect| matches!(effect, Effect::Read(_, ReadCall::Folder(_))))?;
    let Effect::Read(ask, _) = daemon.sent.remove(at) else {
        panic!("not a read");
    };
    Some(ask)
}

/// The read `ask` answered with `root`; the next read of it, when the call goes on to one.
fn answered(daemon: &mut Daemon, ask: AskId, root: &str) -> Option<AskId> {
    let real = FolderRead::Real(root.to_owned());
    daemon.feed(Input::Read(ask, ReadAnswer::Folder(real)));
    read(daemon)
}

/// Both reads of a change answered with `root`.
fn known(daemon: &mut Daemon, gate: AskId, root: &str) {
    let again = answered(daemon, gate, root).expect("read again as it starts");
    assert_eq!(answered(daemon, again, root), None);
}

/// What the shell was asked to rename since, taken, with the number of each.
fn made(daemon: &mut Daemon) -> Vec<(String, AskId)> {
    let mut made = Vec::new();
    daemon.sent.retain(|effect| {
        if let Effect::Read(ask, ReadCall::Files(call)) = effect
            && let FilesOp::Rename { from, .. } = &call.op
        {
            made.push((from.as_str().to_owned(), *ask));
            return false;
        }
        true
    });
    made
}

/// The names of what was asked since.
fn names(daemon: &mut Daemon) -> Vec<String> {
    made(daemon).into_iter().map(|(name, _)| name).collect()
}

/// The one change asked since is `name`, and it ends.
fn ends(daemon: &mut Daemon, name: &str) {
    let made = made(daemon);
    let [(first, ask)] = made.as_slice() else {
        panic!("one change at a time: {made:?}");
    };
    assert_eq!(first, name);
    let changed = ReadAnswer::Files(Ok(FilesDone::Changed));
    daemon.feed(Input::Read(*ask, changed));
}

#[test]
fn a_change_whose_folder_is_read_first_waits_for_the_one_sent_before_it() {
    let work = "/home/me/work";
    // The folder of the second, as it names it, and by its real path: the same or one inside.
    let link = "/home/me/link";
    for (named, real) in [(work, work), (link, "/home/me/work/in")] {
        for read_by_gate in [false, true] {
            let (mut daemon, phone) = slow();
            let mut first = rename(&mut daemon, phone, work, "a");
            let second = rename(&mut daemon, phone, named, "b");
            if read_by_gate {
                first = answered(&mut daemon, first, work).unwrap();
            }
            known(&mut daemon, second, real);
            assert_eq!(names(&mut daemon), Vec::<String>::new(), "{named}");
            if read_by_gate {
                answered(&mut daemon, first, work);
            } else {
                known(&mut daemon, first, work);
            }
            ends(&mut daemon, "a");
            ends(&mut daemon, "b");
        }
    }
}

#[test]
fn a_change_elsewhere_waits_only_until_the_folder_of_the_one_before_it_is_known() {
    let (mut daemon, phone) = slow();
    let first = rename(&mut daemon, phone, "/home/me/work", "a");
    let second = rename(&mut daemon, phone, "/else", "b");
    known(&mut daemon, second, "/else");
    assert_eq!(names(&mut daemon), Vec::<String>::new());
    known(&mut daemon, first, "/home/me/work");
    assert_eq!(names(&mut daemon), ["a", "b"]);
}

/// Refused where it leads, by the gate; not there, as the gate reads it or as it starts.
#[test]
fn a_change_that_comes_to_nothing_holds_none_sent_after_it() {
    let work = "/home/me/work";
    let missing = || ReadAnswer::Folder(FolderRead::Missing);
    for how in ["refused", "gone at the gate", "gone as it starts"] {
        let (mut daemon, phone) = slow();
        let first = rename(&mut daemon, phone, work, "a");
        let second = rename(&mut daemon, phone, work, "b");
        known(&mut daemon, second, work);
        assert_eq!(names(&mut daemon), Vec::<String>::new(), "{how}");
        match how {
            "refused" => assert_eq!(answered(&mut daemon, first, "/elsewhere"), None),
            "gone at the gate" => {
                daemon.feed(Input::Read(first, missing()));
                let again = read(&mut daemon).unwrap();
                daemon.feed(Input::Read(again, missing()));
            }
            _ => {
                let again = answered(&mut daemon, first, work).unwrap();
                daemon.feed(Input::Read(again, missing()));
            }
        }
        assert_eq!(names(&mut daemon), ["b"], "{how}");
    }
}

/// It takes its place when it is let through: behind those sent since, before those sent later.
#[test]
fn a_change_the_owner_is_asked_about_holds_none_and_takes_its_place_once_let_through() {
    let work = "/home/me/work";
    let mut daemon = Daemon::new();
    let laptop = daemon.client(owner());
    let phone = daemon.client(writer(Decision::Ask));
    daemon.slow = true;
    let first = rename(&mut daemon, phone, work, "a");
    let second = rename(&mut daemon, phone, work, "b");
    for gate in [second, first] {
        assert_eq!(answered(&mut daemon, gate, work), None, "it is asked about");
    }
    let asks = daemon.asks_to(laptop);
    daemon.answer_ask(laptop, asks[0].0, "session");
    let second = read(&mut daemon).unwrap();
    assert_eq!(answered(&mut daemon, second, work), None);
    ends(&mut daemon, "b");

    daemon.answer_ask(laptop, asks[1].0, "once");
    let first = read(&mut daemon).unwrap();
    let third = rename(&mut daemon, phone, work, "c");
    known(&mut daemon, third, work);
    assert_eq!(names(&mut daemon), Vec::<String>::new());
    assert_eq!(answered(&mut daemon, first, work), None);
    ends(&mut daemon, "a");
    ends(&mut daemon, "c");
}

#[test]
fn a_connection_that_closed_or_was_revoked_holds_nothing_with_a_folder_unread() {
    let work = "/home/me/work";
    for (revoked, starting) in [(false, false), (false, true), (true, false), (true, true)] {
        let (mut daemon, phone) = slow();
        let mut first = rename(&mut daemon, phone, work, "a");
        let second = rename(&mut daemon, phone, work, "b");
        if starting {
            first = answered(&mut daemon, first, work).unwrap();
        }
        known(&mut daemon, second, work);
        if revoked {
            daemon.regrant(vec![owner()]);
        } else {
            daemon.close(phone);
        }
        // One that only waited its turn is made though the page is shut; a revoked device's never.
        let kept: &[&str] = if revoked { &[] } else { &["b"] };
        assert_eq!(names(&mut daemon), kept);
        let again = answered(&mut daemon, first, work);
        assert_eq!(again, None, "the call went with its connection");
        assert_eq!(names(&mut daemon), Vec::<String>::new());
    }
}

#[test]
fn another_connections_change_waits_for_no_read_of_this_ones() {
    let (mut daemon, phone) = slow();
    daemon.slow = false;
    let laptop = daemon.client(owner());
    daemon.slow = true;
    rename(&mut daemon, phone, "/home/me/work", "a");
    let other = rename(&mut daemon, laptop, "/home/me/work", "b");
    known(&mut daemon, other, "/home/me/work");
    assert_eq!(names(&mut daemon), ["b"]);
}
