//! A device the account's log removed is let in nowhere, whatever `access.toml` still says of it
//! (S1, docs/trust.md): another machine given a role on this one by its line, then removed from
//! the log while its session here is open, is cut by this machine itself, even when the relay
//! keeps the removed device's sockets; and a new session of it is refused.

use crate::members::{CUT_WITHIN, keyed, reach};
use crate::rig::{Rig, ran_ok};
use localixd_conformance::serve::Acp;
use localixd_conformance::{Lie, Outcome, ensure};

pub(crate) fn link_trust_removed_with_a_role_is_cut_by_the_machine(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = keyed(rig)?;
    let device = other.device(rig)?;
    let set = rig.command(&["devices", "set", &device, "--profile", "owner"])?;
    ran_ok(&set, "devices set")?;
    let here = crate::members::device_of(rig, &rig.home)?;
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
