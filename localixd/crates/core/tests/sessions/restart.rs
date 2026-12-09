//! `_ai.localix/daemon/restart` as the sessions see it (D6): answered at once, no new turn taken
//! while it waits, the turns in flight waited for at most their grace, then the daemon ends as on
//! a stop, saying it ends to run again; a stop asked meanwhile ends it for good, and a daemon whose
//! shell cannot run it again refuses.

use localixd_contracts::ext::daemon::RESTART_GRACE_SECONDS;
use localixd_core::{Ended, HarnessEvent, Input, Restart};
use serde_json::json;

use crate::rig::Rig;

const RESTART: &str = "_ai.localix/daemon/restart";

/// A daemon whose shell can run it again, with a session whose turn runs.
fn turning() -> (Rig, localixd_core::ConnId, String) {
    let mut rig = Rig::new();
    rig.core = rig.core.with_restart(Restart::Replaces);
    let me = rig.client();
    let id = rig.new_session(me, "h-1");
    rig.update("h-1", &crate::updates::state("running"));
    (rig, me, id)
}

/// The harness the stop reached ends.
fn harness_ends(rig: &mut Rig) {
    let ended = Ended {
        code: Some(0),
        signal: None,
        stopped: true,
    };
    rig.feed(Input::Harness(
        rig.harness.unwrap(),
        HarnessEvent::Ended(ended),
    ));
}

#[test]
fn a_restart_takes_no_new_turn_and_ends_once_the_turn_in_flight_did() {
    let (mut rig, me, id) = turning();
    let req = rig.request(me, RESTART, json!({}));
    assert_eq!(Rig::answer_to(&rig.drain(me), req), Ok(json!({})));
    assert!(rig.core.restarting());
    assert_eq!(rig.stops, 0, "the turn goes on");

    let prompt = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "hi" }] });
    let req = rig.request(me, "session/prompt", prompt);
    assert_eq!(Rig::answer_to(&rig.drain(me), req), Err(-32600));
    assert!(
        !rig.was_asked("session/prompt"),
        "no new turn reached the harness"
    );

    rig.update("h-1", &crate::updates::state("idle"));
    assert_eq!(rig.stops, 1, "the turn ended: the daemon shuts down");
    harness_ends(&mut rig);
    assert!(rig.exited);
    assert!(rig.core.restarting(), "it ends to run again");
}

#[test]
fn a_turn_past_the_restarts_grace_is_ended_with_the_daemon() {
    let (mut rig, me, _) = turning();
    rig.request(me, RESTART, json!({}));
    rig.tick(RESTART_GRACE_SECONDS * 1000 - 1);
    assert_eq!(rig.stops, 0);
    rig.tick(1);
    assert_eq!(rig.stops, 1, "the grace is over: the harness is stopped");
    harness_ends(&mut rig);
    assert!(rig.exited && rig.core.restarting());
}

#[test]
fn a_stop_asked_during_a_restart_ends_the_daemon_for_good() {
    let (mut rig, me, _) = turning();
    rig.request(me, RESTART, json!({}));
    rig.feed(Input::Shutdown);
    harness_ends(&mut rig);
    assert!(rig.exited);
    assert!(!rig.core.restarting(), "a stop wins over the restart");
}

#[test]
fn with_no_turn_a_restart_ends_at_once() {
    let mut rig = Rig::new();
    rig.core = rig.core.with_restart(Restart::Replaces);
    let me = rig.client();
    rig.request(me, RESTART, json!({}));
    assert!(rig.exited && rig.core.restarting());
}

#[test]
fn a_daemon_its_shell_cannot_run_again_refuses_to_restart() {
    let mut rig = Rig::new();
    let me = rig.client();
    let req = rig.request(me, RESTART, json!({}));
    let got = rig.drain(me);
    assert_eq!(Rig::answer_to(&got, req), Err(-32600));
    assert!(!rig.core.restarting() && !rig.exited);
}
