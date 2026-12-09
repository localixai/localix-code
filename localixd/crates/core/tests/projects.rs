//! The person's projects (`_ai.localix/projects/*`; D5): a folder opened is recorded by its
//! project's root (the folder holding `.git` above it, else itself), opened again moves first,
//! pinned ones come first in pin order, forgotten ones go, the list is bounded and so are the
//! pins, a change is kept by the store before it is answered and told to every client (each
//! hearing only the roots its device may read), a store that refuses changes nothing, and a
//! daemon started again reads what the store kept. Warming is `projects/warm.rs`'s. The core in
//! process, the machine and the store answered by the test.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "projects/rig.rs"]
mod rig;
#[path = "projects/warm.rs"]
mod warm;

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::projects::{PINNED_MAX, PROJECTS_MAX};
use localixd_core::{ProjectRead, RootKind};
use rig::{Rig, code, told};
use serde_json::json;

fn root(path: &str, repo: bool, home: bool) -> ProjectRead {
    let kind = if home {
        RootKind::Home
    } else {
        RootKind::Folder
    };
    ProjectRead::Root {
        path: path.to_owned(),
        repo,
        kind,
    }
}

fn listed(roots: &[(&str, bool)]) -> Vec<(String, bool)> {
    roots
        .iter()
        .map(|(path, pinned)| ((*path).to_owned(), *pinned))
        .collect()
}

#[test]
fn nothing_is_listed_at_first_and_a_folder_opened_is_its_project() {
    let mut rig = Rig::new();
    let me = rig.client();
    assert_eq!(rig.list(me), listed(&[]));
    let opened = rig.open(me, "/w/notes").unwrap();
    assert_eq!(
        opened["project"],
        json!({ "path": "/w/notes", "name": "notes", "pinned": false, "repo": false,
                "openedAt": "2025-12-06T05:46:40.001Z" })
    );
    assert_eq!(rig.list(me), listed(&[("/w/notes", false)]));
    assert_eq!(rig.kept.len(), 1, "the store holds it");
}

#[test]
fn a_folder_inside_a_repository_opens_the_repository_and_twice_is_one_record() {
    let mut rig = Rig::new();
    rig.machine
        .insert("/w/app/src".into(), root("/w/app", true, false));
    let me = rig.client();
    let opened = rig.open(me, "/w/app/src").unwrap();
    assert_eq!(opened["project"]["path"], "/w/app");
    assert_eq!(opened["project"]["repo"], true);
    rig.open(me, "/w/notes").unwrap();
    let again = rig.open(me, "/w/app").unwrap();
    assert!(again["project"]["openedAt"].as_str() > opened["project"]["openedAt"].as_str());
    assert_eq!(
        rig.list(me),
        listed(&[("/w/app", false), ("/w/notes", false)]),
        "the last opened first, each root once"
    );
}

#[test]
fn pinned_come_first_in_the_order_pinned_and_unpinned_go_back_by_when_opened() {
    let mut rig = Rig::new();
    let me = rig.client();
    for path in ["/a", "/b", "/c", "/d"] {
        rig.open(me, path).unwrap();
    }
    rig.pin(me, "/b", true).unwrap();
    let answer = rig.pin(me, "/d", true).unwrap();
    assert_eq!(
        rig::roots(&answer["projects"]),
        listed(&[("/b", true), ("/d", true), ("/c", false), ("/a", false)])
    );
    rig.open(me, "/a").unwrap();
    rig.pin(me, "/b", false).unwrap();
    assert_eq!(
        rig.list(me),
        listed(&[("/d", true), ("/a", false), ("/c", false), ("/b", false)])
    );
}

#[test]
fn a_pin_of_a_root_not_listed_or_past_the_most_is_refused_and_nothing_kept() {
    let mut rig = Rig::new();
    let me = rig.client();
    assert_eq!(code(&rig.pin(me, "/nowhere", true).unwrap_err()), -32602);
    for n in 0..=PINNED_MAX {
        rig.open(me, &format!("/p{n}")).unwrap();
    }
    for n in 0..PINNED_MAX {
        rig.pin(me, &format!("/p{n}"), true).unwrap();
    }
    let writes = rig.writes;
    let past = rig.pin(me, &format!("/p{PINNED_MAX}"), true).unwrap_err();
    assert_eq!(code(&past), -32602);
    assert_eq!(rig.writes, writes, "nothing was written");
    rig.pin(me, "/p0", true).unwrap();
    assert_eq!(rig.writes, writes, "pinning a pinned one changes nothing");
}

#[test]
fn forgotten_ones_go_and_forgetting_one_not_listed_changes_nothing() {
    let mut rig = Rig::new();
    let (me, other) = (rig.client(), rig.client());
    rig.open(me, "/a").unwrap();
    rig.open(me, "/b").unwrap();
    rig.drain(other);
    let answer = rig.forget(me, "/a").unwrap();
    assert_eq!(rig::roots(&answer["projects"]), listed(&[("/b", false)]));
    assert_eq!(told(&rig.drain(other)), [listed(&[("/b", false)])]);
    let writes = rig.writes;
    rig.forget(me, "/a").unwrap();
    assert_eq!(rig.writes, writes);
    assert_eq!(told(&rig.drain(other)), Vec::<Vec<(String, bool)>>::new());
}

#[test]
fn the_list_holds_at_most_the_bound_the_oldest_unpinned_going_first() {
    let mut rig = Rig::new();
    let me = rig.client();
    rig.open(me, "/first").unwrap();
    rig.pin(me, "/first", true).unwrap();
    for n in 0..PROJECTS_MAX {
        rig.open(me, &format!("/n{n}")).unwrap();
    }
    let list = rig.list(me);
    assert_eq!(list.len(), PROJECTS_MAX);
    assert_eq!(list[0], ("/first".to_owned(), true), "a pinned one stays");
    assert!(
        !list.iter().any(|(path, _)| path == "/n0"),
        "the oldest went"
    );
    assert_eq!(rig.kept.len(), PROJECTS_MAX);
}

#[test]
fn a_folder_missing_or_not_a_folder_is_invalid_params_and_nothing_kept() {
    let mut rig = Rig::new();
    rig.machine.insert("/gone".into(), ProjectRead::Missing);
    rig.machine
        .insert("/w/file.txt".into(), ProjectRead::NotAFolder);
    let me = rig.client();
    assert_eq!(code(&rig.open(me, "/gone").unwrap_err()), -32602);
    assert_eq!(code(&rig.open(me, "/w/file.txt").unwrap_err()), -32602);
    assert_eq!(code(&rig.open(me, "").unwrap_err()), -32602, "no path");
    assert_eq!(rig.writes, 0);
    assert_eq!(rig.list(me), listed(&[]));
}

#[test]
fn each_device_lists_and_hears_only_the_roots_it_may_read() {
    let mut rig = Rig::new();
    rig.machine
        .insert("/w/app/src".into(), root("/w/app", true, false));
    let owner = rig.client();
    let scoped = DeviceGrant {
        folders: Some(vec!["/w/app".to_owned()]),
        ..DeviceGrant::owner()
    };
    let guest = rig.client_of(scoped);
    rig.open(owner, "/w/secret").unwrap();
    rig.open(owner, "/w/app").unwrap();
    assert_eq!(rig.list(guest), listed(&[("/w/app", false)]));
    let heard = told(&rig.drain(guest));
    assert_eq!(heard, [listed(&[]), listed(&[("/w/app", false)])]);
    assert_eq!(code(&rig.open(guest, "/w/secret").unwrap_err()), -32003);
    assert_eq!(code(&rig.forget(guest, "/w/secret").unwrap_err()), -32003);
    let narrow = DeviceGrant {
        folders: Some(vec!["/w/app/src".to_owned()]),
        ..DeviceGrant::owner()
    };
    let inner = rig.client_of(narrow);
    let wider = rig.open(inner, "/w/app/src").unwrap_err();
    assert_eq!(
        code(&wider),
        -32003,
        "the root found is above what it may read"
    );
}

#[test]
fn a_folder_the_daemon_made_for_a_client_is_answered_but_never_listed_held_or_told() {
    let mut rig = Rig::new();
    let made = ProjectRead::Root {
        path: "/home/p/.localix/chrome".into(),
        repo: false,
        kind: RootKind::Made,
    };
    rig.machine.insert("/home/p/.localix/chrome".into(), made);
    let browser = rig.client_of(DeviceGrant::browser("/home/p/.localix/chrome".to_owned()));
    let owner = rig.client();
    let opened = rig.open(browser, "/home/p/.localix/chrome").unwrap();
    assert_eq!(opened["project"]["path"], "/home/p/.localix/chrome");
    assert_eq!(opened["project"]["pinned"], false);
    assert_eq!(rig.writes, 0, "nothing is kept");
    assert_eq!(
        rig.list(owner),
        listed(&[]),
        "not one of the person's projects"
    );
    assert_eq!(rig.list(browser), listed(&[]));
    assert_eq!(
        told(&rig.drain(owner)),
        Vec::<Vec<(String, bool)>>::new(),
        "no one is told"
    );
    assert!(
        rig.warm.is_empty() && rig.followed.is_empty(),
        "nothing is held warm"
    );
    rig.close(browser, "/home/p/.localix/chrome");
    assert_eq!(rig.writes, 0);
}

#[test]
fn a_store_that_refuses_changes_nothing_and_tells_no_one() {
    let mut rig = Rig::new();
    let (me, other) = (rig.client(), rig.client());
    rig.open(me, "/a").unwrap();
    rig.drain(other);
    rig.refuse = true;
    assert_eq!(code(&rig.open(me, "/b").unwrap_err()), -32603);
    assert_eq!(code(&rig.pin(me, "/a", true).unwrap_err()), -32603);
    assert_eq!(code(&rig.forget(me, "/a").unwrap_err()), -32603);
    assert_eq!(told(&rig.drain(other)), Vec::<Vec<(String, bool)>>::new());
    rig.refuse = false;
    assert_eq!(rig.list(me), listed(&[("/a", false)]));
    assert!(rig.warm.contains("/a") && !rig.warm.contains("/b"));
}

#[test]
fn a_daemon_started_again_reads_what_the_store_kept_and_goes_on_from_it() {
    let mut rig = Rig::new();
    let me = rig.client();
    rig.open(me, "/a").unwrap();
    rig.open(me, "/b").unwrap();
    rig.pin(me, "/a", true).unwrap();
    let mut rig = rig.restarted();
    let me = rig.client();
    assert_eq!(rig.list(me), listed(&[("/a", true), ("/b", false)]));
    assert!(rig.warm.is_empty(), "nothing is held after a start");
    rig.open(me, "/c").unwrap();
    assert_eq!(
        rig.list(me),
        listed(&[("/a", true), ("/c", false), ("/b", false)])
    );
}
