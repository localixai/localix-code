//! What the work's tests share: a device of its own, a call answered, what a client was told,
//! a task made, and the store's writes held and let go one at a time.

use crate::rig::{CWD, Got, Rig};
use localixd_contracts::access::DeviceGrant;
use localixd_contracts::frame::ReqId;
use localixd_contracts::ids::DeviceId;
use localixd_core::{ConnId, Input, StoreAnswer};
use serde_json::{Value, json};

/// A device of its own with the owner's grant in `folders` (none: every folder).
pub(crate) fn device(name: &str, folders: Option<&[&str]>) -> DeviceGrant {
    DeviceGrant {
        device: DeviceId::try_from(name.to_owned()).unwrap(),
        name: name.to_owned(),
        folders: folders.map(|folders| folders.iter().map(|f| (*f).to_owned()).collect()),
        ..DeviceGrant::owner()
    }
}

/// `method` asked by `conn`, answered: the result or the error's code and data.
pub(crate) fn call(
    rig: &mut Rig,
    conn: ConnId,
    method: &str,
    params: Value,
) -> Result<Value, (i32, Value)> {
    let req = rig.request(conn, method, params);
    let got = rig.drain(conn);
    match Rig::answer_to(&got, req) {
        Ok(result) => Ok(result),
        Err(code) => Err((code, rig.refusals.get(&req).cloned().unwrap_or(Value::Null))),
    }
}

/// The tasks a client was told changed, as `work/changed` said them.
pub(crate) fn told(rig: &mut Rig, conn: ConnId) -> Vec<Value> {
    rig.drain(conn)
        .into_iter()
        .filter_map(|got| match got {
            Got::Note("_ai.localix/work/changed", note) => Some(note["work"].clone()),
            Got::Answer(..) | Got::Note(..) | Got::Ask(..) | Got::Withdraw(_) => None,
        })
        .collect()
}

pub(crate) fn create(
    rig: &mut Rig,
    conn: ConnId,
    operation: &str,
    title: &str,
) -> Result<Value, (i32, Value)> {
    let params = json!({ "operationId": operation, "root": CWD, "title": title });
    call(rig, conn, "_ai.localix/work/create", params).map(|made| made["work"].clone())
}

/// From now on the store keeps each write waiting until [`let_go`] answers it.
pub(crate) fn hold(rig: &mut Rig) {
    rig.store_held = Some(Vec::new());
}

/// How many writes wait for the store.
pub(crate) fn waiting(rig: &Rig) -> usize {
    rig.store_held.as_ref().map_or(0, Vec::len)
}

/// The store answers the oldest write waiting: kept, or refused; writes it causes wait in turn.
pub(crate) fn let_go(rig: &mut Rig, kept: bool) {
    let held = rig.store_held.as_mut().unwrap();
    assert!(!held.is_empty(), "no write waits");
    let (ask, _) = held.remove(0);
    let answer = if kept {
        StoreAnswer::Done
    } else {
        StoreAnswer::Failed("disk full".to_owned())
    };
    rig.feed(Input::Store(ask, answer));
}

/// The answer `conn` was given to `req`: the result, or the error's code and data.
pub(crate) fn answered(rig: &mut Rig, conn: ConnId, req: ReqId) -> Result<Value, (i32, Value)> {
    let got = rig.drain(conn);
    match Rig::answer_to(&got, req) {
        Ok(result) => Ok(result),
        Err(code) => Err((code, rig.refusals.get(&req).cloned().unwrap_or(Value::Null))),
    }
}

/// The tasks `conn` may list in the rig's folder.
pub(crate) fn listed(rig: &mut Rig, conn: ConnId) -> Vec<Value> {
    let page = call(rig, conn, "_ai.localix/work/list", json!({ "root": CWD })).unwrap();
    page["work"].as_array().cloned().unwrap_or_default()
}
