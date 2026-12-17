//! The account's computers on the wire (docs/RELAY.md, "Computers"): the answer of `GET
//! /v1/computers`, `[{"device","name","hostname","platform","version","admission","remote",
//! "online","seen","noise"?,"since"?}]`, `platform` null when the machine did not say, `noise`
//! (base64url) and `since` (Unix seconds) only while its link is held; and the body of `PUT
//! /v1/machines/self`, `{"remote":bool}` and nothing else.

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use relay_domain::{Computer, MachineView};
use serde::Deserialize;
use serde_json::{Value, json};

/// The most bytes the body of `PUT /v1/machines/self` may be.
pub const REMOTE_MOST: usize = 1024;

/// The JSON array of `computers`, each with its machine on the link when it holds one.
#[must_use]
pub fn computers_json(computers: &[(Computer, Option<MachineView>)]) -> String {
    let one = |(c, on): &(Computer, Option<MachineView>)| {
        let mut row = json!({
            "device": c.device.as_str(),
            "name": c.name,
            "hostname": c.hostname,
            "platform": c.platform.map(relay_domain::Platform::label),
            "version": c.version,
            "admission": c.admission.label(),
            "remote": c.remote,
            "online": on.is_some(),
            "seen": c.seen,
        });
        if let (Some(view), Some(fields)) = (on, row.as_object_mut()) {
            let noise = URL_SAFE_NO_PAD.encode(view.hello.noise());
            fields.insert("noise".into(), Value::String(noise));
            fields.insert("since".into(), Value::from(view.since));
        }
        row
    };
    Value::Array(computers.iter().map(one).collect()).to_string()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Remote {
    remote: bool,
}

/// Whether the machine says its remote access is on, when `body` reads as `{"remote":bool}`.
#[must_use]
pub fn read_remote(body: &[u8]) -> Option<bool> {
    if body.len() > REMOTE_MOST {
        return None;
    }
    serde_json::from_slice::<Remote>(body)
        .ok()
        .map(|r| r.remote)
}

#[cfg(test)]
#[path = "computers_tests.rs"]
mod tests;
