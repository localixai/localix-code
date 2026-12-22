//! A relay that lies about the account's trust log (`docs/trust.md`, "What the relay can and
//! cannot do"): it cannot add a device, but it can show an older log or a different one to each
//! device. Each daemon finds it and stops: a log shorter than the one it holds is a conflict,
//! two devices shown two logs find the split when they meet, and neither lets the other in. A
//! split is one device's word: it refuses that stream and is said, and the log is still read, so
//! what the account's other devices write reaches the machine.

use crate::members::{
    Machine, asked, caught_up, closed_as, device_of, head, keyed, open_as, reach, stands,
};
use crate::rig::{Rig, ran_ok};
use localixd_conformance::{Home, Lie, Outcome, ensure};
use localixd_trust::{Hash, Head};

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

/// `other` opens a stream saying the log's entry `held` names is another one: refused `split`,
/// and the rig's machine says so.
fn says_another_head(rig: &Rig, other: &Home, held: &Head) -> Outcome {
    let another = Head {
        head: Hash::from_bytes([7; 32]),
        ..*held
    };
    closed_as(&open_as(rig, other, &another)?.closed()?, "split")?;
    stands(rig, &rig.home, "split").map(drop)
}

/// A machine that found a split goes on reading the log: a device removed on another machine
/// after it is let in nowhere here, though it says a head this machine holds; and the log can
/// still be changed from here.
pub(crate) fn link_trust_a_split_does_not_hold_back_a_removal(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let (other, third) = (keyed(rig)?, keyed(rig)?);
    let device = other.device(rig)?;
    let set = rig.command(&["devices", "set", &device, "--profile", "owner"])?;
    ran_ok(&set, "devices set")?;
    let held = head(rig, &rig.home)?;
    says_another_head(rig, &other.home, &held)?;
    let removed = third.run(rig, &["devices", "remove", &device])?;
    ran_ok(&removed, "devices remove on the third")?;
    caught_up(rig, &third)?;
    closed_as(&open_as(rig, &other.home, &held)?.closed()?, "unknown_key")?;
    let renamed = rig.command(&["devices", "rename", &third.device(rig)?, "box"])?;
    ran_ok(&renamed, "devices rename under a split")?;
    stands(rig, &rig.home, "split").map(drop)
}

/// A relay's log that does not continue this machine's is a conflict, found under a split too: it
/// takes the split's place and stops the log.
pub(crate) fn link_trust_a_conflict_is_found_under_a_split(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = keyed(rig)?;
    says_another_head(rig, &other.home, &head(rig, &rig.home)?)?;
    rig.relay.lie(Some(Lie::Rollback(1)));
    stands(rig, &rig.home, "conflict").map(drop)
}

/// A request already shown as a split is found is approved no more here, though its code is right:
/// the machine says how to start over, and the device that asked is told rather than left waiting.
pub(crate) fn link_trust_no_device_is_approved_under_a_split(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let (other, asks) = (keyed(rig)?, Machine::started(rig)?);
    let (login, code) = asked(rig, &asks)?;
    let held = head(rig, &rig.home)?;
    says_another_head(rig, &other.home, &held)?;
    let approved = rig.command(&["devices", "approve", &code])?;
    ensure(
        approved.code == Some(1) && approved.stderr.contains("devices trust-reset"),
        || format!("devices approve under a split: {approved:?}"),
    )?;
    let ended = login.ended()?;
    ensure(
        ended.code == Some(1) && ended.errors.contains("could not finish"),
        || format!("the login that asked: {ended:?}"),
    )?;
    ensure(head(rig, &rig.home)? == held, || "the log grew".into())
}
