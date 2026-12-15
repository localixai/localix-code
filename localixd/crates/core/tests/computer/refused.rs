//! LXD-043 B1-B3: off by default and every condition at once. Each check refuses with its own
//! reason and asks nothing of the component: a device no built-in grant lets use the computer
//! (the owner's, an unlisted `local`), another protocol, no component or one of another OS user
//! or protocol, the mode or its locked mode off, another app, no running turn, a closed turn, a
//! tool call used before, another permit active, a device that may not drive the session.

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use localixd_core::Input;
use localixd_core::computer::ComputerEvent;
use serde_json::json;

use crate::kit::{began, begin, call, granted, hello, machine, state, turning};
use crate::rig::Rig;

const COMPUTER_REFUSED: i32 = -32014;

#[test]
fn no_built_in_grant_uses_the_computer_the_owners_and_local_included() {
    let mut rig = machine(hello());
    for grant in [DeviceGrant::owner(), DeviceGrant::local()] {
        let conn = rig.client_with(grant);
        let (session, _) = turning(&mut rig, conn);
        let refused = call(
            &mut rig,
            conn,
            "_ai.localix/computer/begin",
            begin(&session, "t-1", false),
        );
        assert_eq!(refused, Err((COMPUTER_REFUSED, "not_granted".to_owned())));
    }
    assert!(rig.computer.is_empty(), "the component was asked nothing");
}

#[test]
fn the_locked_mode_needs_its_own_grant_and_its_own_switch() {
    let mut rig = machine(hello());
    let mut only_use = granted("phone");
    only_use.decisions = only_use
        .decisions
        .with(Capability::ComputerLocked, Decision::Deny);
    let phone = rig.client_with(only_use);
    let (session, _) = turning(&mut rig, phone);
    let refused = call(
        &mut rig,
        phone,
        "_ai.localix/computer/begin",
        begin(&session, "t-1", true),
    );
    assert_eq!(refused.unwrap_err().1, "not_granted");
    let mut rig = machine(localixd_core::computer::ComponentHello {
        locked_on: false,
        ..hello()
    });
    let phone = rig.client_with(granted("phone"));
    let (session, _) = turning(&mut rig, phone);
    let refused = call(
        &mut rig,
        phone,
        "_ai.localix/computer/begin",
        begin(&session, "t-1", true),
    );
    assert_eq!(refused.unwrap_err().1, "off");
    assert!(
        began(&mut rig, phone, begin(&session, "t-2", false)).is_ok(),
        "the mode itself is on"
    );
}

#[test]
fn another_protocol_is_refused_and_told_nothing() {
    let mut rig = machine(hello());
    let phone = rig.client_with(granted("phone"));
    let old = rig.client_with(granted("old"));
    let (session, _) = turning(&mut rig, phone);
    let mut params = begin(&session, "t-1", false);
    params["version"] = json!(2);
    assert_eq!(
        call(&mut rig, phone, "_ai.localix/computer/begin", params)
            .unwrap_err()
            .1,
        "version"
    );
    let refused = call(
        &mut rig,
        phone,
        "_ai.localix/computer/status",
        json!({ "version": 0 }),
    );
    assert_eq!(refused.unwrap_err().1, "version");
    state(&mut rig, phone);
    began(&mut rig, phone, begin(&session, "t-1", false)).unwrap();
    let heard = rig.drain(old);
    assert!(
        !format!("{heard:?}").contains("computer/changed"),
        "a client that never named it hears nothing"
    );
}

#[test]
fn no_component_one_of_another_user_or_protocol_and_the_mode_off_let_nothing_begin() {
    let cases = [
        (None, "unavailable"),
        (
            Some(localixd_core::computer::ComponentHello {
                os_user: "someone".into(),
                ..hello()
            }),
            "unavailable",
        ),
        (
            Some(localixd_core::computer::ComponentHello {
                version: 2,
                ..hello()
            }),
            "unavailable",
        ),
        (
            Some(localixd_core::computer::ComponentHello {
                on: false,
                ..hello()
            }),
            "off",
        ),
    ];
    for (hello, reason) in cases {
        let mut rig = match hello {
            Some(hello) => machine(hello),
            None => Rig::new().computing(crate::kit::USER),
        };
        let phone = rig.client_with(granted("phone"));
        let (session, _) = turning(&mut rig, phone);
        let refused = call(
            &mut rig,
            phone,
            "_ai.localix/computer/begin",
            begin(&session, "t-1", false),
        );
        assert_eq!(refused.unwrap_err().1, reason);
        assert!(rig.computer.is_empty(), "the component was asked nothing");
    }
    // A daemon that was never given its OS user lets no component in.
    let mut rig = Rig::new();
    rig.feed(Input::Computer(ComputerEvent::Hello(Box::new(hello()))));
    let phone = rig.client_with(granted("phone"));
    assert_eq!(state(&mut rig, phone)["state"], "unavailable");
}

#[test]
fn another_app_no_turn_a_closed_turn_a_repeat_and_a_parallel_turn_are_refused() {
    let mut rig = machine(hello());
    let phone = rig.client_with(granted("phone"));
    let idle = rig.new_session(phone, "h-0");
    let no_turn = call(
        &mut rig,
        phone,
        "_ai.localix/computer/begin",
        begin(&idle, "t-1", false),
    );
    assert_eq!(no_turn.unwrap_err().1, "no_turn");
    let (session, prompt) = turning(&mut rig, phone);
    let mut other = begin(&session, "t-1", false);
    other["app"] = json!("com.example.Terminal");
    assert_eq!(
        call(&mut rig, phone, "_ai.localix/computer/begin", other)
            .unwrap_err()
            .1,
        "app"
    );
    let first = began(&mut rig, phone, begin(&session, "t-1", false)).unwrap();
    let web = rig.client_with(granted("web"));
    let (second, _) = turning(&mut rig, web);
    let busy = call(
        &mut rig,
        web,
        "_ai.localix/computer/begin",
        begin(&second, "t-9", false),
    );
    assert_eq!(
        busy.unwrap_err().1,
        "busy",
        "one controlling turn on the machine"
    );
    call(
        &mut rig,
        phone,
        "_ai.localix/computer/end",
        json!({ "version": 1, "permitId": first }),
    )
    .unwrap();
    rig.feed(Input::Computer(ComputerEvent::Ended {
        permit: first,
        relocked: true,
    }));
    let again = call(
        &mut rig,
        phone,
        "_ai.localix/computer/begin",
        begin(&session, "t-1", false),
    );
    assert_eq!(
        again.unwrap_err().1,
        "repeated",
        "a tool call has one permit"
    );
    rig.answer(&prompt, json!({ "messageId": "m-1" }));
    crate::kit::end_turn(&mut rig);
    let closed = call(
        &mut rig,
        phone,
        "_ai.localix/computer/begin",
        begin(&session, "t-2", false),
    );
    assert_eq!(closed.unwrap_err().1, "no_turn", "the turn closed");
}

#[test]
fn a_device_that_may_not_drive_the_session_is_refused() {
    let mut rig = machine(hello());
    let owner = rig.client_with(granted("desk"));
    let (session, _) = turning(&mut rig, owner);
    let mut watcher = granted("watcher");
    watcher.decisions = watcher
        .decisions
        .with(Capability::SessionsPrompt, Decision::Deny);
    let watcher = rig.client_with(watcher);
    let refused = call(
        &mut rig,
        watcher,
        "_ai.localix/computer/begin",
        begin(&session, "t-1", false),
    );
    assert_eq!(refused.unwrap_err().1, "not_granted");
    let mut elsewhere = granted("elsewhere");
    elsewhere.folders = Some(vec!["/elsewhere".to_owned()]);
    let elsewhere = rig.client_with(elsewhere);
    let refused = call(
        &mut rig,
        elsewhere,
        "_ai.localix/computer/begin",
        begin(&session, "t-2", false),
    );
    assert_eq!(refused.unwrap_err().1, "not_granted");
    assert!(rig.computer.is_empty(), "the component was asked nothing");
}
