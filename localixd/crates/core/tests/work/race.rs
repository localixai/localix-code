//! The work while a write is on its way to the store: nothing of it is read or told before the
//! store kept it; the same operation sent twice at once is done once; two changes of one task
//! are taken one after the other, so a refused write takes no other with it; a device whose grant
//! narrows while its change is written is not answered with the task; a refused write loses no
//! receipt it would have pushed out.

use localixd_core::Input;
use serde_json::json;

use crate::kit::{answered, create, device, hold, let_go, listed, told, waiting};
use crate::rig::{CWD, Rig};

fn make(op: &str, title: &str) -> serde_json::Value {
    json!({ "operationId": op, "root": CWD, "title": title })
}

fn rename(op: &str, work: &serde_json::Value, revision: u64, title: &str) -> serde_json::Value {
    json!({ "operationId": op, "workId": work["workId"], "revision": revision, "title": title })
}

#[test]
fn a_task_is_read_and_told_by_no_one_before_the_store_kept_it() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let web = rig.client_with(device("web", None));
    hold(&mut rig);
    let req = rig.request(desk, "_ai.localix/work/create", make("op-1", "Review"));
    assert_eq!(waiting(&rig), 1);
    assert!(listed(&mut rig, web).is_empty(), "not kept yet");
    assert!(told(&mut rig, web).is_empty(), "nothing told yet");
    let_go(&mut rig, true);
    let made = answered(&mut rig, desk, req).unwrap();
    assert_eq!(told(&mut rig, web), vec![made["work"].clone()]);
    assert_eq!(listed(&mut rig, web), vec![made["work"].clone()]);
}

#[test]
fn the_same_operation_sent_twice_at_once_makes_one_task() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    hold(&mut rig);
    let first = rig.request(desk, "_ai.localix/work/create", make("op-1", "Review"));
    let second = rig.request(desk, "_ai.localix/work/create", make("op-1", "Review"));
    assert_eq!(waiting(&rig), 1, "the second waits for the first");
    let_go(&mut rig, true);
    assert_eq!(
        waiting(&rig),
        0,
        "and is answered from its receipt, written nowhere"
    );
    let got = rig.drain(desk);
    let (one, two) = (Rig::answer_to(&got, first), Rig::answer_to(&got, second));
    assert_eq!(one, two);
    assert_eq!(listed(&mut rig, desk).len(), 1);
}

#[test]
fn a_change_refused_by_the_store_takes_no_other_with_it() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let web = rig.client_with(device("web", None));
    let task = create(&mut rig, desk, "op-1", "Review").unwrap();
    told(&mut rig, web);
    hold(&mut rig);
    let a = rig.request(
        desk,
        "_ai.localix/work/update",
        rename("op-a", &task, 1, "A"),
    );
    let b = rig.request(
        web,
        "_ai.localix/work/update",
        rename("op-b", &task, 1, "B"),
    );
    assert_eq!(
        waiting(&rig),
        1,
        "one change of the work is written at a time"
    );
    let_go(&mut rig, false);
    assert_eq!(answered(&mut rig, desk, a).unwrap_err().0, -32603);
    let_go(&mut rig, true);
    let kept = answered(&mut rig, web, b).unwrap();
    assert_eq!(
        (
            kept["work"]["title"].clone(),
            kept["work"]["revision"].clone()
        ),
        (json!("B"), json!(2))
    );
    assert_eq!(
        told(&mut rig, desk),
        vec![kept["work"].clone()],
        "told once, as kept"
    );
}

#[test]
fn of_two_changes_at_one_revision_the_second_meets_the_first_as_kept() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let web = rig.client_with(device("web", None));
    let task = create(&mut rig, desk, "op-1", "Review").unwrap();
    hold(&mut rig);
    let a = rig.request(
        desk,
        "_ai.localix/work/update",
        rename("op-a", &task, 1, "A"),
    );
    let b = rig.request(
        web,
        "_ai.localix/work/update",
        rename("op-b", &task, 1, "B"),
    );
    let_go(&mut rig, true);
    let first = answered(&mut rig, desk, a).unwrap();
    assert_eq!(waiting(&rig), 0, "the second is refused without a write");
    let (code, data) = answered(&mut rig, web, b).unwrap_err();
    assert_eq!(code, -32013);
    assert_eq!(data["work"], first["work"]);
}

#[test]
fn a_device_narrowed_while_its_change_is_written_is_not_answered_with_the_task() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let phone = rig.client_with(device("phone", None));
    hold(&mut rig);
    let req = rig.request(phone, "_ai.localix/work/create", make("op-1", "Secret"));
    let narrowed = device("phone", Some(&["/elsewhere"]));
    rig.feed(Input::Grants(vec![device("desk", None), narrowed]));
    rig.drain(phone);
    let_go(&mut rig, true);
    let got = rig.drain(phone);
    let answer = Rig::answer_to(&got, req);
    assert_eq!(
        answer.unwrap_err(),
        -32003,
        "kept, but no longer the device's to read"
    );
    assert!(
        !format!("{got:?}").contains("Secret"),
        "the title never reaches it"
    );
    assert_eq!(told(&mut rig, desk).len(), 1, "the others are told");
}

#[test]
fn a_write_the_store_refuses_loses_no_receipt_it_would_have_pushed_out() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let mut made = Vec::new();
    for n in 0..256 {
        made.push(create(&mut rig, desk, &format!("op-{n}"), "Task").unwrap());
    }
    hold(&mut rig);
    let req = rig.request(desk, "_ai.localix/work/create", make("op-new", "One more"));
    let_go(&mut rig, false);
    assert_eq!(answered(&mut rig, desk, req).unwrap_err().0, -32603);
    rig.store_held = None;
    for (n, first) in made.iter().enumerate() {
        let again = create(&mut rig, desk, &format!("op-{n}"), "Task").unwrap();
        assert_eq!(&again, first, "op-{n} is answered as it was");
    }
}
