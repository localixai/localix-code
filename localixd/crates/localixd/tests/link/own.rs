//! A machine's own device of the account is no device that connects to it: its devices list
//! (`_ai.localix/devices/list`, `localixd devices list`) names `local` for the person at it and
//! the account's other devices, never itself (docs/devices.md).

use crate::members::{self, device_of};
use crate::rig::{Rig, ran_ok};
use localixd_conformance::{Failure, Outcome, ensure};
use serde_json::json;

pub(crate) fn link_trust_the_machine_does_not_list_itself(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let own = device_of(rig, &rig.home)?;
    let mut local = members::client(rig)?;
    let answer = local.request("_ai.localix/devices/list", &json!({}))?;
    let rows = answer["result"]["devices"]
        .as_array()
        .ok_or_else(|| Failure(format!("no list: {answer}")))?;
    ensure(rows.iter().any(|row| row["id"] == "local"), || {
        format!("local is not listed: {answer}")
    })?;
    ensure(rows.iter().all(|row| row["id"] != own.as_str()), || {
        format!("the machine lists itself ({own}): {answer}")
    })?;
    let listed = rig.command(&["devices", "list"])?;
    ran_ok(&listed, "devices list")?;
    ensure(!listed.stdout.contains(own.as_str()), || {
        format!("devices list names the machine itself: {}", listed.stdout)
    })
}
