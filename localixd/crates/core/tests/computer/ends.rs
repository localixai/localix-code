//! LXD-043 B2-B3: a permit's life. The caller is answered only once the component began it; it
//! ends with its moment, its caller leaving, its turn, a narrowed grant, a stop or a person's
//! touch (which pauses everything until the machine is unlocked by hand, the action never done
//! again); an end the component does not confirm locked again leaves the machine to be looked
//! at. Nothing brings a permit back: a client back, a daemon run again (the component's held
//! permit is ended, not resumed), the same call again.

use localixd_contracts::access::{Capability, Decision};
use localixd_contracts::ext::computer::{PERMIT_MOST_MS, START_WITHIN_MS};
use localixd_core::Input;
use localixd_core::computer::{ComponentHello, ComputerCall, ComputerEvent};
use serde_json::json;

use crate::kit::{
    began, begin, call, end_turn, ended, granted, hello, machine, pass, state, turning,
};
use crate::rig::Rig;

#[test]
fn the_caller_is_answered_once_the_component_began_and_only_those_who_named_the_protocol_hear() {
    let mut rig = machine(hello());
    let phone = rig.client_with(granted("phone"));
    let mut viewer = granted("viewer");
    viewer.decisions = viewer
        .decisions
        .with(Capability::ComputerUse, Decision::Deny);
    let viewer = rig.client_with(viewer);
    assert_eq!(state(&mut rig, viewer)["state"], "ready");
    let (session, _) = turning(&mut rig, phone);
    let req = rig.request(
        phone,
        "_ai.localix/computer/begin",
        begin(&session, "t-1", true),
    );
    assert_eq!(
        Rig::answer_to(&rig.drain(phone), req).unwrap_err(),
        crate::rig::NO_ANSWER,
        "not before it began"
    );
    let Some(ComputerCall::Begin {
        permit,
        app,
        locked,
        ..
    }) = rig.computer.last().cloned()
    else {
        panic!("asked")
    };
    assert_eq!((app.as_str(), locked), (crate::kit::APP, true));
    rig.feed(Input::Computer(ComputerEvent::Began(permit.clone())));
    let answered = Rig::answer_to(&rig.drain(phone), req).unwrap();
    assert_eq!(answered["permitId"], permit.as_str());
    let seen = state(&mut rig, viewer);
    assert_eq!(seen["state"], "active");
    assert!(
        seen.get("permitId").is_none(),
        "no permit's id without computer.use"
    );
    assert_eq!(state(&mut rig, phone)["permitId"], permit.as_str());
}

#[test]
fn a_component_late_to_begin_or_a_moment_passed_ends_the_permit() {
    let mut rig = machine(hello());
    let phone = rig.client_with(granted("phone"));
    let (session, _) = turning(&mut rig, phone);
    let req = rig.request(
        phone,
        "_ai.localix/computer/begin",
        begin(&session, "t-1", false),
    );
    let Some(ComputerCall::Begin { permit, .. }) = rig.computer.last().cloned() else {
        panic!()
    };
    pass(&mut rig, START_WITHIN_MS);
    assert!(ended(&rig, &permit));
    assert_eq!(Rig::answer_to(&rig.drain(phone), req).unwrap_err(), -32014);
    rig.feed(Input::Computer(ComputerEvent::Ended {
        permit,
        relocked: true,
    }));
    let held = began(&mut rig, phone, begin(&session, "t-2", false)).unwrap();
    pass(&mut rig, PERMIT_MOST_MS - 1);
    assert!(!ended(&rig, &held), "not before its moment");
    pass(&mut rig, 1);
    assert!(ended(&rig, &held));
    assert_eq!(state(&mut rig, phone)["reason"], "expired");
}

#[test]
fn the_caller_leaving_the_turn_ending_and_a_narrowed_grant_each_end_it() {
    for end in ["left", "turn_ended", "regranted"] {
        let mut rig = machine(hello());
        let phone = rig.client_with(granted("phone"));
        let desk = rig.client_with(granted("desk"));
        let (session, prompt) = turning(&mut rig, phone);
        let permit = began(&mut rig, phone, begin(&session, "t-1", false)).unwrap();
        // The same grants given again end nothing.
        rig.feed(Input::Grants(vec![granted("phone"), granted("desk")]));
        assert!(!ended(&rig, &permit));
        match end {
            "left" => rig.close(phone),
            "turn_ended" => {
                rig.answer(&prompt, json!({ "messageId": "m-1" }));
                end_turn(&mut rig);
            }
            _ => {
                let mut narrowed = granted("phone");
                narrowed.decisions = narrowed
                    .decisions
                    .with(Capability::ComputerUse, Decision::Deny);
                rig.feed(Input::Grants(vec![narrowed, granted("desk")]));
            }
        }
        assert!(ended(&rig, &permit), "{end}");
        assert_eq!(state(&mut rig, desk)["reason"], end);
    }
}

#[test]
fn a_persons_touch_pauses_everything_until_unlocked_by_hand_and_nothing_is_done_again() {
    let mut rig = machine(hello());
    let phone = rig.client_with(granted("phone"));
    let (session, _) = turning(&mut rig, phone);
    let permit = began(&mut rig, phone, begin(&session, "t-1", true)).unwrap();
    rig.feed(Input::Computer(ComputerEvent::Touched));
    assert!(ended(&rig, &permit));
    rig.feed(Input::Computer(ComputerEvent::Ended {
        permit,
        relocked: true,
    }));
    assert_eq!(state(&mut rig, phone)["state"], "paused");
    let refused = call(
        &mut rig,
        phone,
        "_ai.localix/computer/begin",
        begin(&session, "t-2", true),
    );
    assert_eq!(refused.unwrap_err().1, "paused");
    let asked = rig.computer.len();
    rig.feed(Input::Computer(ComputerEvent::Unlocked));
    assert_eq!(rig.computer.len(), asked, "unlocking repeats nothing");
    assert_eq!(state(&mut rig, phone)["state"], "ready");
}

#[test]
fn an_end_not_confirmed_locked_again_leaves_the_machine_to_be_looked_at() {
    for gone in [true, false] {
        let mut rig = machine(hello());
        let phone = rig.client_with(granted("phone"));
        let (session, _) = turning(&mut rig, phone);
        let permit = began(&mut rig, phone, begin(&session, "t-1", true)).unwrap();
        call(
            &mut rig,
            phone,
            "_ai.localix/computer/end",
            json!({ "version": 1, "permitId": permit }),
        )
        .unwrap();
        let busy = call(
            &mut rig,
            phone,
            "_ai.localix/computer/begin",
            begin(&session, "t-2", true),
        );
        assert_eq!(
            busy.unwrap_err().1,
            "busy",
            "until the component confirms the end"
        );
        if gone {
            rig.feed(Input::Computer(ComputerEvent::Gone));
        } else {
            rig.feed(Input::Computer(ComputerEvent::Ended {
                permit,
                relocked: false,
            }));
        }
        assert_eq!(state(&mut rig, phone)["state"], "check");
        rig.feed(Input::Computer(ComputerEvent::Hello(Box::new(hello()))));
        let refused = call(
            &mut rig,
            phone,
            "_ai.localix/computer/begin",
            begin(&session, "t-3", true),
        );
        assert_eq!(refused.unwrap_err().1, "check");
        rig.feed(Input::Computer(ComputerEvent::Unlocked));
        assert!(began(&mut rig, phone, begin(&session, "t-4", true)).is_ok());
    }
}

#[test]
fn nothing_brings_a_permit_back_a_client_back_a_daemon_run_again_or_the_call_again() {
    let mut rig = machine(hello());
    let phone = rig.client_with(granted("phone"));
    let (session, _) = turning(&mut rig, phone);
    let permit = began(&mut rig, phone, begin(&session, "t-1", false)).unwrap();
    rig.close(phone);
    assert!(ended(&rig, &permit));
    rig.feed(Input::Computer(ComputerEvent::Ended {
        permit: permit.clone(),
        relocked: true,
    }));
    let again = rig.client_with(granted("phone"));
    assert!(state(&mut rig, again).get("permitId").is_none());
    let repeated = call(
        &mut rig,
        again,
        "_ai.localix/computer/begin",
        begin(&session, "t-1", false),
    );
    assert_eq!(repeated.unwrap_err().1, "repeated");
    // A daemon run again: the component's permit from before is ended, never resumed.
    let mut fresh = Rig::new().computing(crate::kit::USER);
    fresh.feed(Input::Computer(ComputerEvent::Hello(Box::new(
        ComponentHello {
            active: Some(permit.clone()),
            ..hello()
        },
    ))));
    assert_eq!(
        fresh.computer,
        vec![ComputerCall::End {
            permit: permit.clone()
        }]
    );
    fresh.feed(Input::Computer(ComputerEvent::Began(permit)));
    let phone = fresh.client_with(granted("phone"));
    assert_eq!(
        state(&mut fresh, phone)["state"],
        "ready",
        "a begin it never asked is not taken"
    );
}
