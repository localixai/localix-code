//! The answer of `GET /v1/machines` (docs/RELAY.md, "Clients"): the account's machines on the
//! link, `[{"device","name","hostname","version","noise","since"}]`, `noise` in base64url and
//! `since` in Unix seconds.

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use relay_domain::MachineView;
use serde_json::{Value, json};

/// The JSON array of `machines`.
#[must_use]
pub fn machines_json(machines: &[MachineView]) -> String {
    let one = |m: &MachineView| {
        json!({
            "device": m.device.as_str(),
            "name": m.hello.name(),
            "hostname": m.hello.hostname(),
            "version": m.hello.version(),
            "noise": URL_SAFE_NO_PAD.encode(m.hello.noise()),
            "since": m.since,
        })
    };
    Value::Array(machines.iter().map(one).collect()).to_string()
}

#[cfg(test)]
#[path = "machines_tests.rs"]
mod tests;
