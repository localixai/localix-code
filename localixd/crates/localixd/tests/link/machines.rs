//! Another machine of the account (docs/devices.md, "Another machine of yours"), as the account's
//! trust log decides it: a machine signed in to another account links too, with a log of its
//! own, but is never listed, never reached and never let in.

use crate::members::{Machine, device_of, reach, stands};
use crate::rig::{LINK_WITHIN, Rig, ran_ok};
use localixd_conformance::serve;
use localixd_conformance::{Failure, Home, Outcome, ensure};
use serde_json::Value;

/// `localixd machines --json` in `home`.
pub(crate) fn listed(rig: &Rig, home: &Home) -> Result<Vec<Value>, Failure> {
    let ran = serve::run(rig.binary(), home, &["machines", "--json"])?;
    ran_ok(&ran, "machines --json")?;
    let value: Value = serde_json::from_str(&ran.stdout)
        .map_err(|error| Failure(format!("machines --json: {error}: {ran:?}")))?;
    value["machines"]
        .as_array()
        .cloned()
        .ok_or_else(|| Failure(format!("machines --json: {value}")))
}

/// A machine of another account signs its own genesis. Neither lists the other, `acp
/// --machine` to it is refused before any dial (it is not in this account's log), and the relay
/// never joined a stream between them.
pub(crate) fn link_machines_other_account_isolated(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    rig.issuer.with(|issuer| issuer.sign_in_as("someone-else"));
    let other = Machine::started(rig)?;
    serve::sign_in(rig.binary(), &other.home, &rig.issuer)?;
    rig.relay.wait_trusted(2, LINK_WITHIN)?;
    let theirs = stands(rig, &other.home, "member")?;
    ensure(
        theirs["devices"]
            .as_array()
            .is_some_and(|all| all.len() == 1),
        || format!("the other account's log: {theirs}"),
    )?;
    let device = other.device(rig)?;
    let own = device_of(rig, &rig.home)?;
    for (home, name) in [(&rig.home, "ours"), (&other.home, "theirs")] {
        let seen = listed(rig, home)?;
        ensure(seen.is_empty(), || format!("{name} lists {seen:?}"))?;
    }
    let answer = reach(rig, &rig.home, &device)?;
    let words = answer["error"]["message"].as_str().unwrap_or_default();
    ensure(words.contains("not in the account's trust log"), || {
        format!("acp --machine to another account: {answer}")
    })?;
    let back = reach(rig, &other.home, &own)?;
    ensure(back.get("error").is_some(), || {
        format!("reached from another account: {back}")
    })?;
    let dials = rig.relay.dials();
    let joined = dials
        .iter()
        .any(|dial| dial.path.starts_with("/v1/connect/") && dial.closed.is_none());
    ensure(!joined, || format!("a connection was joined: {dials:?}"))
}
