//! The Localix Account and its machines as `acp --embedded` answers them (docs/account.md,
//! docs/devices.md): only `localixd serve` keeps the sign-in and reaches the relay, so every call
//! is answered `-32603` with that reason, after the contract has read its params (a way it does
//! not know, or a device id that is not one, is `-32602`). What a `serve` answers is
//! `tests/account.rs`'s and `tests/link.rs`'s, against the fake issuer and relay.

use localixd_conformance::{Daemon, Outcome, ensure};
use serde_json::json;

/// Status, a begin, a cancel and a sign-out refused with the reason; a begin of an unknown way
/// refused by the contract.
pub(crate) fn account_embedded_keeps_none(daemon: &mut Daemon) -> Outcome {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    let init = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
    daemon.request("initialize", &init)?;
    let attempt = json!({ "attemptId": "00000000000000000000000000000000" });
    for (method, params) in [
        ("_ai.localix/auth/status", json!({})),
        ("_ai.localix/auth/begin", json!({ "how": "code" })),
        ("_ai.localix/auth/cancel", attempt),
        ("_ai.localix/auth/signOut", json!({})),
    ] {
        let refused = daemon.request(method, &params)?;
        let reason = &refused["error"]["data"]["reason"];
        ensure(
            refused["error"]["code"] == -32603
                && reason == "this daemon keeps no sign-in: run localixd serve",
            || format!("{method}: {refused}"),
        )?;
    }
    let unknown = daemon.request("_ai.localix/auth/begin", &json!({ "how": "pigeon" }))?;
    ensure(unknown["error"]["code"] == -32602, || format!("{unknown}"))
}

/// The machines' list and a pairing refused with the reason; a pairing with a device id that is
/// not one refused by the contract.
pub(crate) fn machines_embedded_reach_none(daemon: &mut Daemon) -> Outcome {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    let init = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
    daemon.request("initialize", &init)?;
    let device = "0123456789abcdef0123456789abcdef";
    for (method, params) in [
        ("_ai.localix/machines/list", json!({})),
        (
            "_ai.localix/machines/pair",
            json!({ "device": device, "code": "abcd-efgh-ijkl-mnop" }),
        ),
    ] {
        let refused = daemon.request(method, &params)?;
        let reason = &refused["error"]["data"]["reason"];
        ensure(
            refused["error"]["code"] == -32603
                && reason == "this daemon keeps no sign-in: run localixd serve",
            || format!("{method}: {refused}"),
        )?;
    }
    let wrong = json!({ "device": "Not-A-Device", "code": "abcd" });
    let unknown = daemon.request("_ai.localix/machines/pair", &wrong)?;
    ensure(unknown["error"]["code"] == -32602, || format!("{unknown}"))
}
