//! Remote access through ACP (`_ai.localix/remote/set` and the account state's `remote` and
//! `link`, docs/protocol.md; V3): a browser paired over the relay reads it on and connected, and
//! is refused turning it off (`-32003`, `not-here`: it would end its own way in, S1); a client on
//! the machine (`localixd acp`, the device `local`) turns it off, reads it off and offline, turns
//! it on and reads it connected again. Every message is checked against the ACP v2 schema and the
//! whole is compared with its recording; the client on the machine waits for each change through
//! `localixd remote status`, so the recording holds one status per state, never a poll; the
//! notifications are left out of it, as they come when the machine gets to them.

use crate::members;
use crate::rig::{LINK_WITHIN, Rig};
use localixd_conformance::relay::acp_v2_mismatches;
use localixd_conformance::serve::{self, Acp};
use localixd_conformance::{Direction, Failure, Outcome, ensure};
use serde_json::{Value, json};

/// `method` asked of the client on the machine, its request and answer kept in the case's trace
/// once the answer is held to its method's type.
fn asked(rig: &mut Rig, local: &mut Acp, method: &str, params: &Value) -> Result<Value, Failure> {
    let answer = local.request(method, params)?;
    let mismatches = acp_v2_mismatches(&answer, Some(method));
    ensure(mismatches.is_empty(), || {
        format!("not ACP v2: {answer}\n  {}", mismatches.join("\n  "))
    })?;
    let request = json!({ "jsonrpc": "2.0", "id": answer["id"], "method": method,
                          "params": params });
    rig.trace.push(Direction::ToDaemon, request);
    rig.trace.push(Direction::FromDaemon, answer.clone());
    Ok(answer)
}

/// Waits until `localixd remote status` says `words`.
fn stands(rig: &Rig, words: &str) -> Outcome {
    let mut last = None;
    let said = serve::eventually(LINK_WITHIN, || {
        let ran = rig.command(&["remote", "status"]);
        let found = ran.as_ref().is_ok_and(|ran| ran.stdout.contains(words));
        last = Some(ran);
        found
    });
    ensure(said, || {
        format!("remote status never said {words:?}: {last:?}")
    })
}

/// "only a client on this machine may turn remote access on or off"
pub(crate) fn link_remote_set_on_the_machine_alone(rig: &mut Rig) -> Outcome {
    let (_browser, mut paired) = rig.paired()?;
    let status = paired.request("_ai.localix/auth/status", &json!({}))?;
    ensure(
        status["result"]["remote"] == "on" && status["result"]["link"] == "connected",
        || format!("the browser's status: {status}"),
    )?;
    let refused = paired.request("_ai.localix/remote/set", &json!({ "on": false }))?;
    ensure(
        refused["error"]["code"] == -32003 && refused["error"]["data"]["reason"] == "not-here",
        || format!("remote/set from the browser: {refused}"),
    )?;
    // Its requests and answers: a notification comes when its change does (`devices/changed`
    // as the pairing settles), which is the machine's timing, not this contract.
    for (direction, message) in &paired.messages {
        if message.get("id").is_some() {
            rig.trace.push(*direction, message.clone());
        }
    }
    let mut local = members::client(rig)?;
    for (on, words, remote, link) in [
        (false, "Remote access is off", "off", "offline"),
        (true, "reach this computer", "on", "connected"),
    ] {
        let set = asked(
            rig,
            &mut local,
            "_ai.localix/remote/set",
            &json!({ "on": on }),
        )?;
        ensure(set["result"] == json!({}), || {
            format!("remote/set {on}: {set}")
        })?;
        stands(rig, words)?;
        let status = asked(rig, &mut local, "_ai.localix/auth/status", &json!({}))?;
        ensure(
            status["result"]["remote"] == remote && status["result"]["link"] == link,
            || format!("the status after remote/set {on}: {status}"),
        )?;
    }
    Ok(())
}
