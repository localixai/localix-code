//! A device the account's log removed is let in nowhere, whatever `access.toml` still says of it
//! (S1, docs/trust.md): another machine given a role on this one by its line, then removed from
//! the log while its session here is open, is cut by this machine itself, even when the relay
//! keeps the removed device's sockets; and a new session of it is refused. With it go the
//! enrolment keys nobody used yet, whoever made them: a key made before the removal lets nobody
//! back in. And its role here goes too: let in again, it has the role it is given then.

use crate::members::{
    CUT_WITHIN, Machine, caught_up, device_of, enroll_key_in, keyed, one_request, reach, stands,
    state,
};
use crate::rig::{LINK_WITHIN, Rig, ran_ok};
use localixd_conformance::serve::{self, Acp};
use localixd_conformance::{Lie, Outcome, ensure};

pub(crate) fn link_trust_removed_with_a_role_is_cut_by_the_machine(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = keyed(rig)?;
    let device = other.device(rig)?;
    let set = rig.command(&["devices", "set", &device, "--profile", "owner"])?;
    ran_ok(&set, "devices set")?;
    let here = device_of(rig, &rig.home)?;
    let mut session = Acp::start(rig.binary(), &other.home, &["acp", "--machine", &here])?;
    let opened = session.request("session/list", &serde_json::json!({}))?;
    ensure(opened.get("result").is_some(), || {
        format!("the session was not opened: {opened}")
    })?;
    rig.relay.lie(Some(Lie::KeepRemoved));
    let removed = rig.command(&["devices", "remove", &device])?;
    ran_ok(&removed, "devices remove")?;
    ensure(session.ended_within(CUT_WITHIN), || {
        "the removed machine's session with this one is still open".into()
    })?;
    let answer = reach(rig, &other.home, &here)?;
    ensure(answer.get("error").is_some(), || {
        format!("reached after its removal: {answer}")
    })
}

/// A device removed takes every unused enrolment key with it: the one it made joins nobody.
pub(crate) fn link_trust_removing_a_device_cancels_unused_keys(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = keyed(rig)?;
    let device = other.device(rig)?;
    let key = enroll_key_in(rig, &other.home, "spare")?;
    caught_up(rig, &other)?;
    let removed = rig.command(&["devices", "remove", &device])?;
    ran_ok(&removed, "devices remove")?;
    let held = state(rig, &rig.home)?;
    ensure(held["enrollKeys"] == serde_json::json!([]), || {
        format!("keys left after the removal: {held}")
    })?;
    let joins = other.run(rig, &["devices", "join", "--enroll-key", &key])?;
    ensure(
        joins.code == Some(1) && joins.stderr.contains("holds no such key"),
        || format!("devices join with the key: {joins:?}"),
    )?;
    let after = state(rig, &other.home)?;
    ensure(after["standing"] != "member", || {
        format!("back in the log: {after}")
    })
}

/// `other` opens a session on the rig's machine, where it has no role: a call that needs one is
/// refused saying so.
fn has_no_role(rig: &Rig, other: &Machine) -> Outcome {
    let here = device_of(rig, &rig.home)?;
    let mut session = Acp::start(rig.binary(), &other.home, &["acp", "--machine", &here])?;
    let listed = session.request("session/list", &serde_json::json!({}))?;
    let error = &listed["error"];
    ensure(
        error["code"] == -32003 && error["data"]["reason"] == "no-role",
        || format!("session/list after joining again with no role: {listed}"),
    )
}

/// A device removed and approved again with no role has none, though it was an owner before.
pub(crate) fn link_trust_a_removed_devices_role_does_not_come_back(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = keyed(rig)?;
    let device = other.device(rig)?;
    let set = rig.command(&["devices", "set", &device, "--profile", "owner"])?;
    ran_ok(&set, "devices set")?;
    ran_ok(
        &rig.command(&["devices", "remove", &device])?,
        "devices remove",
    )?;
    let mut asks = Acp::start(rig.binary(), &other.home, &["acp"])?;
    let asked = asks.request("_ai.localix/trust/join", &serde_json::json!({}))?;
    ensure(asked.get("result").is_some(), || {
        format!("trust/join: {asked}")
    })?;
    one_request(rig)?;
    let mut held = serde_json::Value::Null;
    let shown = serve::eventually(LINK_WITHIN, || {
        held = state(rig, &other.home).unwrap_or_default();
        held["joining"]["code"].is_string()
    });
    ensure(shown, || {
        format!("the removed device shows no code: {held}")
    })?;
    let code = held["joining"]["code"].as_str().unwrap_or_default();
    let approved = rig.command(&["devices", "approve", code, "--no-role"])?;
    ran_ok(&approved, "devices approve --no-role")?;
    stands(rig, &other.home, "member")?;
    has_no_role(rig, &other)
}

/// The same on a machine that was off meanwhile, and reads the removal and the new entry at once.
pub(crate) fn link_trust_a_role_goes_with_a_removal_read_late(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let (other, third) = (keyed(rig)?, keyed(rig)?);
    let device = other.device(rig)?;
    let set = rig.command(&["devices", "set", &device, "--profile", "owner"])?;
    ran_ok(&set, "devices set")?;
    rig.stopped();
    let removed = third.run(rig, &["devices", "remove", &device])?;
    ran_ok(&removed, "devices remove on the third")?;
    let key = enroll_key_in(rig, &third.home, "again")?;
    let joins = other.run(rig, &["devices", "join", "--enroll-key", &key])?;
    ran_ok(&joins, "devices join")?;
    rig.serve()?;
    caught_up(rig, &other)?;
    // The log is read before the link is up, and only over the link is the machine reached.
    rig.relay.wait_open(3, LINK_WITHIN)?;
    has_no_role(rig, &other)
}
