//! A relay that lies about the account's trust log (`docs/trust.md`, "What the relay can and
//! cannot do"): it cannot add a device, but it can show an older log or a different one to each
//! device. Each daemon finds it and stops: a log shorter than the one it holds is a conflict,
//! two devices shown two logs find the split when they meet, and neither lets the other in.

use crate::members::{device_of, keyed, reach, stands};
use crate::rig::{Rig, ran_ok};
use localixd_conformance::{Lie, Outcome, ensure};

/// Two machines in the log (three entries); the relay then shows it with its genesis alone.
/// Both refuse to go back: each stands in conflict and says why.
pub(crate) fn link_trust_rollback_is_refused(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = keyed(rig)?;
    rig.relay.lie(Some(Lie::Rollback(1)));
    for home in [&rig.home, &other.home] {
        let stopped = stands(rig, home, "conflict")?;
        ensure(
            stopped["problem"].is_string() && stopped["seq"] == 3,
            || format!("after a rollback: {stopped}"),
        )?;
    }
    Ok(())
}

/// Two machines in the log; the relay then keeps a log for each. Each renames the other, and
/// each rename is taken by the lying relay into its own log. When the first reaches the second,
/// the heads they carry differ at one place: the stream closes `split`, the first is told the
/// relay showed two logs, and the second stands split.
pub(crate) fn link_trust_split_is_found(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = keyed(rig)?;
    let (own, theirs) = (device_of(rig, &rig.home)?, other.device(rig)?);
    rig.relay.lie(Some(Lie::Fork));
    let renamed = rig.command(&["devices", "rename", &theirs, "box"])?;
    ran_ok(&renamed, "devices rename on the first")?;
    let renamed = other.run(rig, &["devices", "rename", &own, "desk"])?;
    ran_ok(&renamed, "devices rename on the second")?;
    let answer = reach(rig, &rig.home, &theirs)?;
    let words = answer["error"]["message"].as_str().unwrap_or_default();
    ensure(words.contains("two logs"), || {
        format!("acp --machine over a split: {answer}")
    })?;
    let split = stands(rig, &other.home, "split")?;
    ensure(split["problem"].is_string(), || format!("split: {split}"))
}
