//! How a link ends besides a drop (docs/link.md, "The machine's side"): the relay restarts and
//! the machine dials again; a newer link of the same device replaces it (4409) and it stays down,
//! saying so; signing out closes it and nothing dials again.

use crate::rig::{LINK_WITHIN, Rig, ran_ok};
use localixd_conformance::serve::{eventually, link_status};
use localixd_conformance::{Failure, Home, Outcome, ensure};
use std::time::Duration;

/// `{"restarting":{"inMs":200}}` and 1012: the machine dials again, the link comes back up.
pub(crate) fn link_relay_restart_redials(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    rig.relay.restart(200);
    rig.relay.wait_link(2, LINK_WITHIN)?;
    rig.relay.wait_open(1, LINK_WITHIN)
}

/// A second `serve` with this machine's keys (its folder copied) links as the same device: the
/// relay closes the first link 4409, whose status then reads `replaced`, and the first machine
/// does not dial again.
pub(crate) fn link_replaced_by_a_newer_link(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let twin = Home::new();
    for file in ["identity.key", "device.key", "account.json"] {
        let (from, to) = (rig.home.path().join(file), twin.path().join(file));
        std::fs::copy(&from, &to).map_err(|error| Failure(format!("{file}: {error}")))?;
    }
    let _twin = rig.serve_in(&twin)?;
    rig.relay.wait_link(2, LINK_WITHIN)?;
    let replaced = eventually(LINK_WITHIN, || {
        link_status(&rig.home).is_some_and(|status| status["state"] == "replaced")
    });
    ensure(replaced, || {
        format!("the first link's status: {:?}", link_status(&rig.home))
    })?;
    let dials = rig.relay.dials();
    let devices: Vec<_> = dials
        .iter()
        .filter_map(|dial| dial.device.as_ref())
        .collect();
    ensure(devices.windows(2).all(|two| two[0] == two[1]), || {
        format!("not one device: {dials:?}")
    })?;
    // Time for a dial that must not come: the first machine stays down.
    std::thread::park_timeout(Duration::from_secs(3));
    ensure(
        rig.relay.links_dialled() == 2 && rig.relay.links_open() == 1,
        || format!("after the replacement: {:?}", rig.relay.dials()),
    )
}

/// `localixd logout`: the link closes, and no link is dialled again.
pub(crate) fn link_sign_out_closes(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    ran_ok(&rig.command(&["logout"])?, "logout")?;
    rig.relay.wait_open(0, LINK_WITHIN)?;
    std::thread::park_timeout(Duration::from_secs(3));
    ensure(rig.relay.links_dialled() == 1, || {
        format!("dialled after signing out: {:?}", rig.relay.dials())
    })
}
