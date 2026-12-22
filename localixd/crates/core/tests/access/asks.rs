//! Asking the owner: the owner's yes (once, session, always), the owner's no, nobody's answer, a
//! manager that comes late, the bound on held calls (S6), and what a yes and a manager's own right
//! to answer come to once a grant changes.

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use serde_json::json;

use crate::fixture::Daemon;
use crate::grants::{asks_to_start, device, owner};
use crate::refused;

/// "once: the call goes on, and the next one is asked again".
#[test]
fn once_lets_the_call_on_and_the_next_is_asked_again() {
    let mut daemon = Daemon::new();
    let laptop = daemon.client(owner());
    let phone = daemon.client(asks_to_start());
    let work = daemon.work();
    let held = daemon.send_new(phone, &work, None);
    let asks = daemon.asks_to(laptop);
    assert_eq!(asks.len(), 1);
    assert_eq!(
        asks[0].1,
        json!({
            "device": { "id": "phone", "name": "phone" },
            "capability": "sessions.start",
            "target": { "folder": work, "harness": "alpha" },
            "method": "session/new",
        })
    );
    daemon.answer_ask(laptop, asks[0].0, "once");
    assert!(daemon.outcome(phone, held).is_ok());
    daemon.send_new(phone, &work, None);
    assert_eq!(daemon.asks_to(laptop).len(), 1, "asked again");
}

/// "session: not asked again on this connection, asked again on another", and "always" holds for
/// the connection at once (another connection reads it from `access.toml`, once the keeper wrote
/// it: `always_is_kept_by_the_keeper`).
#[test]
fn session_and_always_hold_for_the_connection() {
    for answer in ["session", "always"] {
        let mut daemon = Daemon::new();
        let laptop = daemon.client(owner());
        let phone = daemon.client(asks_to_start());
        let work = daemon.work();
        let held = daemon.send_new(phone, &work, None);
        let ask = daemon.asks_to(laptop)[0].0;
        daemon.answer_ask(laptop, ask, answer);
        assert!(daemon.outcome(phone, held).is_ok());
        assert!(daemon.new_session(phone, &work, None).is_ok());
        assert!(
            daemon.asks_to(laptop).is_empty(),
            "{answer}: not asked again"
        );
        let again = daemon.client(asks_to_start());
        daemon.send_new(again, &work, None);
        assert_eq!(
            daemon.asks_to(laptop).len(),
            1,
            "{answer}: asked on another"
        );
    }
}

/// "deny: refused, and nothing reaches the harness".
#[test]
fn deny_refuses_and_nothing_reaches_the_harness() {
    let mut daemon = Daemon::new();
    let laptop = daemon.client(owner());
    let phone = daemon.client(asks_to_start());
    let held = daemon.send_new(phone, &daemon.work(), None);
    let ask = daemon.asks_to(laptop)[0].0;
    daemon.answer_ask(laptop, ask, "deny");
    let error = daemon.outcome(phone, held).unwrap_err();
    assert_eq!(refused(&error), ("denied", "sessions.start"));
    assert_eq!(daemon.spawned(), 0);
}

/// "nobody to ask", "a device that only reads is never asked", and "the asking device is never
/// asked, even on another of its connections".
#[test]
fn nobody_to_ask_is_refused_at_once() {
    let mut daemon = Daemon::new();
    let tv = daemon.client(device(
        &[(Capability::SessionsRead, Decision::Allow)],
        None,
        None,
    ));
    let manager_too = {
        let mut grant = asks_to_start();
        grant.decisions = grant
            .decisions
            .with(Capability::DevicesManage, Decision::Allow);
        grant
    };
    let other = daemon.client(manager_too.clone());
    let tablet = daemon.client(manager_too);
    let error = daemon
        .new_session(tablet, &daemon.work(), None)
        .unwrap_err();
    assert_eq!(refused(&error), ("nobody-to-ask", "sessions.start"));
    assert_eq!(daemon.asks_to(tv).len() + daemon.asks_to(other).len(), 0);
}

/// A manager whose client did not advertise the extension is not sent `_ai.localix/access/ask`
/// (a plain ACP client could not answer it): with no other manager, the call is refused at once.
#[test]
fn a_manager_that_did_not_advertise_the_extension_is_not_asked() {
    let mut daemon = Daemon::new();
    let plain = daemon.client_with(owner(), &json!({}));
    let tablet = daemon.client(asks_to_start());
    let error = daemon
        .new_session(tablet, &daemon.work(), None)
        .unwrap_err();
    assert_eq!(refused(&error), ("nobody-to-ask", "sessions.start"));
    assert_eq!(daemon.asks_to(plain), Vec::new());
}

/// "timeout: nobody answers in time, and the ask is withdrawn".
#[test]
fn past_the_timeout_the_call_is_refused_and_the_ask_withdrawn() {
    let mut daemon = Daemon::new();
    let laptop = daemon.client(owner());
    let phone = daemon.client(asks_to_start());
    let held = daemon.send_new(phone, &daemon.work(), None);
    let ask = daemon.asks_to(laptop)[0].0;
    daemon.wait(59_999);
    assert_eq!(daemon.answers(phone, held).len(), 0, "still waiting");
    daemon.wait(1);
    let error = daemon.outcome(phone, held).unwrap_err();
    assert_eq!(refused(&error), ("timeout", "sessions.start"));
    assert_eq!(daemon.withdrawn(laptop), vec![ask]);
}

/// "a manager that connects while the call waits is asked too".
#[test]
fn a_manager_that_connects_while_the_call_waits_is_asked_too() {
    let mut daemon = Daemon::new();
    let waiting = daemon.client(owner());
    let phone = daemon.client(asks_to_start());
    let held = daemon.send_new(phone, &daemon.work(), None);
    let first = daemon.asks_to(waiting)[0].0;
    let late = daemon.client(owner());
    let asks = daemon.asks_to(late);
    assert_eq!(asks.len(), 1);
    daemon.answer_ask(late, asks[0].0, "once");
    assert!(daemon.outcome(phone, held).is_ok());
    assert_eq!(daemon.withdrawn(waiting), vec![first]);
}

/// A manager's failure or a malformed answer takes back only its copy; the call waits on.
#[test]
fn a_failed_answer_leaves_the_call_waiting() {
    let mut daemon = Daemon::new();
    let laptop = daemon.client(owner());
    let phone = daemon.client(asks_to_start());
    let held = daemon.send_new(phone, &daemon.work(), None);
    let ask = daemon.asks_to(laptop)[0].0;
    daemon.answer_raw(laptop, ask, Ok(json!({ "answer": "maybe" })));
    assert_eq!(daemon.answers(phone, held).len(), 0);
    daemon.wait(60_000);
    let error = daemon.outcome(phone, held).unwrap_err();
    assert_eq!(refused(&error), ("timeout", "sessions.start"));
}

/// The asking client leaving ends its held calls and withdraws their asks.
#[test]
fn the_asking_client_leaving_withdraws_its_asks() {
    let mut daemon = Daemon::new();
    let laptop = daemon.client(owner());
    let phone = daemon.client(asks_to_start());
    daemon.send_new(phone, &daemon.work(), None);
    let ask = daemon.asks_to(laptop)[0].0;
    daemon.close(phone);
    assert_eq!(daemon.withdrawn(laptop), vec![ask]);
    daemon.answer_ask(laptop, ask, "once");
    assert_eq!(daemon.spawned(), 0, "a late answer runs nothing");
}

/// S6: one connection holds at most `HELD_PER_CONNECTION` calls waiting for the owner.
#[test]
fn held_calls_are_bounded_per_connection() {
    let mut daemon = Daemon::new();
    daemon.client(owner());
    let phone = daemon.client(asks_to_start());
    let work = daemon.work();
    for _ in 0..localixd_core::access::HELD_PER_CONNECTION {
        daemon.send_new(phone, &work, None);
    }
    let error = daemon.new_session(phone, &work, None).unwrap_err();
    assert_eq!(error["code"], -32603);
}

/// "always: the device's grant is changed": the capability goes to the keeper, for the device's
/// allow list in `access.toml`; "once" and "session" keep nothing.
#[test]
fn always_is_kept_by_the_keeper() {
    for (answer, kept) in [("once", false), ("session", false), ("always", true)] {
        let mut daemon = Daemon::new();
        let laptop = daemon.client(owner());
        let phone = daemon.client(asks_to_start());
        let work = daemon.work();
        let held = daemon.send_new(phone, &work, None);
        let ask = daemon.asks_to(laptop)[0].0;
        daemon.answer_ask(laptop, ask, answer);
        assert!(daemon.outcome(phone, held).is_ok());
        let expected = if kept {
            vec![(
                asks_to_start().device.to_string(),
                Capability::SessionsStart,
            )]
        } else {
            Vec::new()
        };
        assert_eq!(daemon.kept(), expected, "{answer}");
    }
}

/// The phone's grant with `sessions.start` decided so.
fn starting(decision: Decision) -> DeviceGrant {
    let mut grant = asks_to_start();
    grant.decisions = grant.decisions.with(Capability::SessionsStart, decision);
    grant
}

/// "a capability put back to ask is asked about at the device's next use of it, on the connection
/// a manager had said session or always to": the grant's decision changed since the yes.
#[test]
fn a_capability_put_back_to_ask_is_asked_about_again() {
    for (answer, between) in [
        ("always", Decision::Allow),
        ("session", Decision::Allow),
        ("session", Decision::Deny),
    ] {
        let mut daemon = Daemon::new();
        let laptop = daemon.client(owner());
        let phone = daemon.client(asks_to_start());
        let work = daemon.work();
        let held = daemon.send_new(phone, &work, None);
        let ask = daemon.asks_to(laptop)[0].0;
        daemon.answer_ask(laptop, ask, answer);
        assert!(daemon.outcome(phone, held).is_ok());
        daemon.regrant(vec![owner(), starting(between)]);
        let allowed = daemon.new_session(phone, &work, None).is_ok();
        assert_eq!(allowed, between == Decision::Allow, "{answer}, {between:?}");
        assert!(daemon.asks_to(laptop).is_empty(), "{answer}, {between:?}");
        daemon.regrant(vec![owner(), starting(Decision::Ask)]);
        daemon.send_new(phone, &work, None);
        let asked = daemon.asks_to(laptop).len();
        assert_eq!(asked, 1, "{answer}, {between:?}: asked again");
    }
}

/// "a session yes holds through a change that leaves the capability as it was"
#[test]
fn a_yes_holds_through_an_unrelated_change() {
    let mut daemon = Daemon::new();
    let laptop = daemon.client(owner());
    let phone = daemon.client(asks_to_start());
    let work = daemon.work();
    let held = daemon.send_new(phone, &work, None);
    let ask = daemon.asks_to(laptop)[0].0;
    daemon.answer_ask(laptop, ask, "session");
    assert!(daemon.outcome(phone, held).is_ok());
    let mut renamed = asks_to_start();
    renamed.name = "my phone".to_owned();
    renamed.decisions = renamed
        .decisions
        .with(Capability::UsageRead, Decision::Deny);
    daemon.regrant(vec![owner(), renamed]);
    assert!(daemon.new_session(phone, &work, None).is_ok());
    assert!(daemon.asks_to(laptop).is_empty(), "not asked again");
}

/// "an answer counts only from a device that manages devices as it answers": one lowered while the
/// ask was on its screen allows nothing, and the call waits for another manager or its timeout.
#[test]
fn an_answer_of_a_device_that_manages_no_more_allows_nothing() {
    for answer in ["once", "session", "always", "deny"] {
        for another in [true, false] {
            let mut daemon = Daemon::new();
            let mut manager = owner();
            manager.device = "tablet".to_owned().try_into().unwrap();
            let mut lowered = manager.clone();
            lowered.decisions = lowered
                .decisions
                .with(Capability::DevicesManage, Decision::Deny);
            let tablet = daemon.client(manager);
            let phone = daemon.client(asks_to_start());
            let held = daemon.send_new(phone, &daemon.work(), None);
            let ask = daemon.asks_to(tablet)[0].0;
            daemon.regrant(vec![owner(), asks_to_start(), lowered]);
            daemon.answer_ask(tablet, ask, answer);
            assert!(daemon.answers(phone, held).is_empty(), "{answer}");
            assert!(daemon.kept().is_empty(), "{answer}");
            assert_eq!(daemon.spawned(), 0, "{answer}: nothing was started");
            if another {
                let laptop = daemon.client(owner());
                let ask = daemon.asks_to(laptop)[0].0;
                daemon.answer_ask(laptop, ask, "once");
                assert!(daemon.outcome(phone, held).is_ok(), "{answer}");
            } else {
                daemon.wait(60_000);
                let error = daemon.outcome(phone, held).unwrap_err();
                assert_eq!(refused(&error), ("timeout", "sessions.start"), "{answer}");
            }
        }
    }
}
