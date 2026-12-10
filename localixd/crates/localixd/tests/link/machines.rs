//! Another machine of the account (docs/devices.md, "Another machine of yours"): two daemons
//! signed in to one account link, each lists the other with `localixd machines`, one pairs with
//! the other under the code its `devices add` shows, and `localixd acp --machine` then speaks ACP
//! to it through the relay. A machine of another account is never listed, never reached.

use crate::rig::{LINK_WITHIN, Rig, ran_ok};
use localixd_conformance::serve::{self, Ran, Serve};
use localixd_conformance::{Failure, Home, Outcome, ensure};
use serde_json::{Value, json};

/// A second machine: its folder, its `serve`, signed in at the rig's issuer and linked as the
/// `n`-th link.
struct Other {
    home: Home,
    _serve: Serve,
}

impl Other {
    fn linked(rig: &Rig, n: usize) -> Result<Self, Failure> {
        let home = Home::new();
        let serve = rig.serve_in(&home)?;
        rig.sign_in(&home)?;
        rig.relay.wait_link(n, LINK_WITHIN)?;
        Ok(Self {
            home,
            _serve: serve,
        })
    }

    /// Its device, as `localixd identity` says it.
    fn device(&self, binary: &std::path::Path) -> Result<String, Failure> {
        let ran = serve::run(binary, &self.home, &["identity"])?;
        let device = ran
            .stdout
            .lines()
            .find_map(|line| line.strip_prefix("device: "));
        device
            .map(str::to_owned)
            .ok_or_else(|| Failure(format!("identity: {ran:?}")))
    }

    /// `localixd devices add` on it: the code it shows.
    fn invite(&self, binary: &std::path::Path) -> Result<String, Failure> {
        let ran = serve::run(binary, &self.home, &["devices", "add"])?;
        let code = ran
            .stdout
            .lines()
            .find_map(|line| line.split_once("type: "));
        code.map(|(_, code)| code.trim().to_owned())
            .ok_or_else(|| Failure(format!("devices add: {ran:?}")))
    }
}

fn binary() -> &'static std::path::Path {
    std::path::Path::new(env!("CARGO_BIN_EXE_localixd"))
}

/// `localixd machines --json` on the rig's machine.
fn listed(rig: &Rig) -> Result<Vec<Value>, Failure> {
    let ran = rig.command(&["machines", "--json"])?;
    ran_ok(&ran, "machines --json")?;
    let value: Value = serde_json::from_str(&ran.stdout)
        .map_err(|error| Failure(format!("machines --json: {error}: {ran:?}")))?;
    value["machines"]
        .as_array()
        .cloned()
        .ok_or_else(|| Failure(format!("machines --json: {value}")))
}

/// An ACP `initialize` as a v2 client says it.
fn initialize() -> String {
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    let info = json!({ "name": "machines-test", "version": "0" });
    json!({ "jsonrpc": "2.0", "id": 0, "method": "initialize",
            "params": { "protocolVersion": 2, "capabilities": capabilities, "info": info } })
    .to_string()
}

/// Two machines of one account: each lists the other, not paired; the rig's pairs with the
/// other under its code, lists it paired, and `acp --machine` is answered `initialize` by it,
/// as a device it knows.
pub(crate) fn link_machines_list_pair_and_reach(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = Other::linked(rig, 2)?;
    let device = other.device(binary())?;
    let before = listed(rig)?;
    ensure(
        before.len() == 1 && before[0]["device"] == device.as_str() && before[0]["paired"] == false,
        || format!("before pairing: {before:?}"),
    )?;
    let code = other.invite(binary())?;
    let paired = rig.command(&["machines", "pair", &device, &code])?;
    ran_ok(&paired, "machines pair")?;
    ensure(paired.stdout.starts_with("Paired with "), || {
        format!("machines pair: {paired:?}")
    })?;
    let after = listed(rig)?;
    ensure(after.len() == 1 && after[0]["paired"] == true, || {
        format!("after pairing: {after:?}")
    })?;
    let args = ["acp", "--machine", device.as_str()];
    let answer = serve::first_answer(binary(), &rig.home, &args, &initialize())?;
    let answer: Value = serde_json::from_str(&answer)
        .map_err(|error| Failure(format!("acp --machine: {error}: {answer}")))?;
    let access = &answer["result"]["_meta"]["ai.localix/daemon"]["access"];
    ensure(
        answer["result"]["protocolVersion"] == 2 && access["device"].is_string(),
        || format!("acp --machine answered: {answer}"),
    )?;
    let reached = serve::run(binary(), &other.home, &["devices", "list", "--json"])?;
    let id = access["device"].as_str().unwrap_or_default();
    ensure(reached.stdout.contains(id), || {
        format!("the other machine does not know {id}: {reached:?}")
    })
}

/// A machine signed in to another account links too, but the rig's never lists it, cannot pair
/// with it and cannot reach it: the relay closes the connection 4404 as for a machine offline.
pub(crate) fn link_machines_other_account_isolated(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    rig.issuer.with(|issuer| issuer.sign_in_as("someone-else"));
    let other = Other::linked(rig, 2)?;
    let device = other.device(binary())?;
    let seen = listed(rig)?;
    ensure(seen.is_empty(), || format!("another account's: {seen:?}"))?;
    let code = other.invite(binary())?;
    let paired: Ran = rig.command(&["machines", "pair", &device, &code])?;
    ensure(
        paired.code == Some(1) && paired.stderr.contains("not online"),
        || format!("machines pair to another account: {paired:?}"),
    )?;
    let dials = rig.relay.dials();
    let refused = dials
        .iter()
        .any(|dial| dial.path == format!("/v1/connect/{device}") && dial.closed == Some(4404));
    ensure(refused, || format!("no connection closed 4404: {dials:?}"))
}
