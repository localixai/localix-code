//! What the computer's tests share: a machine whose component is there and turned on, a device
//! granted the computer, a session with a turn running, and its calls.

use std::collections::BTreeSet;

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use localixd_contracts::ext::computer::BundleId;
use localixd_contracts::ids::{DeviceId, PermitId};
use localixd_core::computer::{ComponentHello, ComputerCall, ComputerEvent};
use localixd_core::{ConnId, Input};
use serde_json::{Value, json};

use crate::rig::{Asked, Rig};

/// The OS user the daemon runs as in these tests.
pub(crate) const USER: &str = "me";
/// The app the owner approved.
pub(crate) const APP: &str = "com.example.Notes";

/// A device of its own with the owner's grant and `computer.use` and `computer.locked` added.
pub(crate) fn granted(name: &str) -> DeviceGrant {
    let mut grant = DeviceGrant {
        device: DeviceId::try_from(name.to_owned()).unwrap(),
        name: name.to_owned(),
        ..DeviceGrant::owner()
    };
    grant.decisions = (grant.decisions)
        .with(Capability::ComputerUse, Decision::Allow)
        .with(Capability::ComputerLocked, Decision::Allow);
    grant
}

/// The component's first word: ours, turned on, the locked mode too, one app approved.
pub(crate) fn hello() -> ComponentHello {
    ComponentHello {
        version: 1,
        os_user: USER.to_owned(),
        on: true,
        locked_on: true,
        apps: BTreeSet::from([BundleId::try_from(APP.to_owned()).unwrap()]),
        active: None,
    }
}

/// A rig for [`USER`] whose component said `hello`.
pub(crate) fn machine(hello: ComponentHello) -> Rig {
    let mut rig = Rig::new().computing(USER);
    rig.feed(Input::Computer(ComputerEvent::Hello(Box::new(hello))));
    rig
}

/// A session of `conn` with a turn running: the prompt asked of the harness, not answered.
pub(crate) fn turning(rig: &mut Rig, conn: ConnId) -> (String, Asked) {
    let id = rig.new_session(conn, "h-1");
    let prompt = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "go" }] });
    rig.request(conn, "session/prompt", prompt);
    (id, rig.take("session/prompt"))
}

/// A begin's params.
pub(crate) fn begin(session: &str, tool: &str, locked: bool) -> Value {
    json!({ "version": 1, "sessionId": session, "toolCallId": tool, "app": APP, "locked": locked })
}

/// `method` asked by `conn`: the result, or the error's code and reason.
pub(crate) fn call(
    rig: &mut Rig,
    conn: ConnId,
    method: &str,
    params: Value,
) -> Result<Value, (i32, String)> {
    let req = rig.request(conn, method, params);
    let got = rig.drain(conn);
    match Rig::answer_to(&got, req) {
        Ok(result) => Ok(result),
        Err(code) => {
            let data = rig.refusals.get(&req).cloned().unwrap_or(Value::Null);
            let said = rig.said.get(&req).cloned().unwrap_or_default();
            Err((code, data["reason"].as_str().map_or(said, str::to_owned)))
        }
    }
}

/// A begin the component began at once: its permit.
pub(crate) fn began(rig: &mut Rig, conn: ConnId, params: Value) -> Result<PermitId, (i32, String)> {
    let req = rig.request(conn, "_ai.localix/computer/begin", params);
    if let Some(ComputerCall::Begin { permit, .. }) = rig.computer.last().cloned() {
        rig.feed(Input::Computer(ComputerEvent::Began(permit)));
    }
    let got = rig.drain(conn);
    match Rig::answer_to(&got, req) {
        Ok(result) => Ok(PermitId::new(
            result["permitId"].as_str().unwrap().to_owned(),
        )),
        Err(code) => {
            let data = rig.refusals.get(&req).cloned().unwrap_or(Value::Null);
            let said = rig.said.get(&req).cloned().unwrap_or_default();
            Err((code, data["reason"].as_str().map_or(said, str::to_owned)))
        }
    }
}

/// Whether the core last asked the component to end `permit`.
pub(crate) fn ended(rig: &Rig, permit: &PermitId) -> bool {
    rig.computer.contains(&ComputerCall::End {
        permit: permit.clone(),
    })
}

/// Where it stands, as `conn` reads it.
pub(crate) fn state(rig: &mut Rig, conn: ConnId) -> Value {
    call(
        rig,
        conn,
        "_ai.localix/computer/status",
        json!({ "version": 1 }),
    )
    .unwrap()
}

/// The harness says the turn of its session `h-1` ended.
pub(crate) fn end_turn(rig: &mut Rig) {
    let ended =
        json!({ "sessionUpdate": "state_update", "state": "idle", "stopReason": "end_turn" });
    rig.update("h-1", &ended);
}

/// The clock moves `ms` on, each due moment on the way at its own time.
pub(crate) fn pass(rig: &mut Rig, ms: u64) {
    let until = rig.now + ms;
    while let Some(due) = rig.core.next_due().filter(|due| due.as_millis() <= until) {
        rig.now = rig.now.max(due.as_millis());
        rig.feed(Input::Due);
    }
    rig.now = until;
}
