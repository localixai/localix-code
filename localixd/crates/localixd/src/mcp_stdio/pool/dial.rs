//! Dialing `localixd serve` (local and remote through the relay) and matching computer names or
//! device ids for `mcp_stdio/pool.rs`.

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::path::Path;

use localixd_contracts::ext::machine::MachineInfoResult;
use localixd_contracts::ext::machines::{AccountMachine, MachineId, MachinesListResult};
use localixd_mcp_runner::{ClientHandle, Target};
use localixd_transport::{CLIENT_MESSAGE_BYTES, Socket};
use serde_json::json;

use crate::log::Logger;

pub(super) async fn dial_local(
    home: &Path,
    env: &BTreeMap<String, String>,
    log: Logger,
) -> Result<Target, String> {
    let socket = crate::autostart::socket(home);
    let lines = crate::autostart::reach(home, &socket, crate::autostart::LOCAL_URL, env, log)
        .await
        .ok_or_else(|| "could not reach or start localixd serve".to_owned())?;
    let client = ClientHandle::connect(lines)
        .await
        .map_err(|error| format!("localixd handshake failed: {}", error.message))?;
    let info: MachineInfoResult = client
        .call_typed("_ai.localix/machine/info", json!({}))
        .await
        .map_err(|error| format!("could not read local machine info: {}", error.message))?;
    Ok(Target {
        device_id: None,
        client,
        info,
        cwd: None,
    })
}

pub(super) async fn dial_remote(
    home: &Path,
    device_id: &str,
    name: &str,
) -> Result<Target, String> {
    let socket = crate::autostart::socket(home);
    let url = format!("{}?machine={device_id}", crate::autostart::LOCAL_URL);
    let lines = Socket::connect_to(&socket, &url, CLIENT_MESSAGE_BYTES)
        .await
        .map_err(|error| format!("could not reach `{name}` through localixd: {error}"))?;
    let client = ClientHandle::connect(lines)
        .await
        .map_err(|error| format!("could not connect to `{name}`: {}", error.message))?;
    let info: MachineInfoResult = client
        .call_typed("_ai.localix/machine/info", json!({}))
        .await
        .map_err(|error| format!("could not read info of `{name}`: {}", error.message))?;
    Ok(Target {
        device_id: Some(device_id.to_owned()),
        client,
        info,
        cwd: None,
    })
}

pub(super) async fn remote_machines(local: &ClientHandle) -> Result<Vec<AccountMachine>, String> {
    let result: MachinesListResult = local
        .call_typed("_ai.localix/machines/list", json!({}))
        .await
        .map_err(|error| error.message)?;
    Ok(result.machines)
}

pub(super) fn matches_local(wanted: &str, info: &MachineInfoResult) -> bool {
    wanted.eq_ignore_ascii_case("local")
        || wanted.eq_ignore_ascii_case("this")
        || wanted.eq_ignore_ascii_case(info.name.as_str())
        || wanted.eq_ignore_ascii_case(&info.hostname)
}

/// The machine `wanted` names: its device id, a start of it, its name or its host name. A whole
/// device id is that machine's alone: the list holds only those online now, and a name or a host
/// name is what a machine says of itself, so one that says another's id is not taken for it.
pub(super) fn pick_machine<'a>(
    wanted: &str,
    machines: &'a [AccountMachine],
    local: &MachineInfoResult,
) -> Result<&'a AccountMachine, String> {
    let id = MachineId::try_from(wanted.to_ascii_lowercase()).ok();
    let hits: Vec<&AccountMachine> = machines
        .iter()
        .filter(|m| match &id {
            Some(id) => m.device == *id,
            None => {
                m.name.eq_ignore_ascii_case(wanted)
                    || m.hostname.eq_ignore_ascii_case(wanted)
                    || (wanted.len() >= 8 && m.device.as_str().starts_with(wanted))
            }
        })
        .collect();
    match hits.as_slice() {
        [one] => Ok(one),
        [] => {
            let mut names = vec![format!("{} (this computer)", local.name.as_str())];
            names.extend(
                machines
                    .iter()
                    .map(|m| format!("{} ({})", m.name, m.device)),
            );
            Err(format!(
                "no connected computer matches `{wanted}`; available: {}",
                names.join(", ")
            ))
        }
        many => {
            let list: Vec<String> = many
                .iter()
                .map(|m| format!("{} ({})", m.name, m.device))
                .collect();
            Err(format!(
                "`{wanted}` matches several computers; pass the device id: {}",
                list.join(", ")
            ))
        }
    }
}

pub(super) fn format_computers(
    local: &MachineInfoResult,
    remotes: Result<Vec<AccountMachine>, String>,
    active_computer: Option<&str>,
    cwds: &BTreeMap<Option<String>, String>,
) -> String {
    let local_mark = if active_computer.is_none() {
        " [this computer, active]"
    } else {
        " [this computer]"
    };
    let local_cwd = cwds
        .get(&None)
        .map_or(String::new(), |dir| format!(", cwd: {dir}"));
    let mut out = String::new();
    let _infallible = writeln!(
        out,
        "{} ({}){local_mark} (hostname: {}{local_cwd})",
        local.name.as_str(),
        local.os,
        local.hostname
    );
    match remotes {
        Ok(machines) if machines.is_empty() => {
            out.push_str("No other computers of this account are online right now.");
        }
        Ok(machines) => {
            for machine in machines {
                let id = machine.device.as_str().to_owned();
                let active = if active_computer == Some(id.as_str()) {
                    " [active]"
                } else {
                    ""
                };
                let cwd = cwds
                    .get(&Some(id))
                    .map_or(String::new(), |dir| format!(", cwd: {dir}"));
                let _infallible = writeln!(
                    out,
                    "{} — online{active} (hostname: {}, id: {}, localixd {}{cwd})",
                    machine.name, machine.hostname, machine.device, machine.version
                );
            }
            if out.ends_with('\n') {
                let _popped = out.pop();
            }
        }
        Err(why) => {
            let _infallible = write!(out, "Other computers unavailable: {why}");
        }
    }
    out
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "test code")]
mod tests {
    use localixd_contracts::ext::machine::MachineInfoResult;
    use localixd_contracts::ext::machines::AccountMachine;
    use serde_json::json;

    use super::pick_machine;

    const ONLINE: &str = "aaaaaaaa1111111111111111aaaaaaaa";
    const OFFLINE: &str = "bbbbbbbb2222222222222222bbbbbbbb";

    fn local() -> MachineInfoResult {
        serde_json::from_value(json!({
            "os": "linux", "kernel": "6.1", "arch": "x86_64", "name": "here",
            "hostname": "here.local", "cpus": 1, "memory": 1,
            "daemon": { "version": "0.0.0", "startedAt": "2026-12-22T00:00:00.000Z", "uptimeSeconds": 1 },
        }))
        .unwrap()
    }

    fn online(name: &str, hostname: &str) -> AccountMachine {
        serde_json::from_value(json!({
            "device": ONLINE, "name": name, "hostname": hostname, "version": "0.0.0",
        }))
        .unwrap()
    }

    /// The list holds only the machines online now, so an active computer that went away is not in
    /// it: another that gives that id as its name or host name is not that computer.
    #[test]
    fn a_device_id_is_no_machine_that_only_says_it_of_itself() {
        for wanted in [OFFLINE.to_owned(), OFFLINE.to_uppercase()] {
            for machine in [online("mini", OFFLINE), online(OFFLINE, "mini.local")] {
                let refused = pick_machine(&wanted, &[machine], &local()).unwrap_err();
                assert!(
                    refused.contains("no connected computer matches"),
                    "{refused}"
                );
            }
        }
    }

    #[test]
    fn a_machine_is_picked_by_its_id_a_start_of_it_its_name_or_its_host_name() {
        let machines = [online("mini", "mini.local")];
        for wanted in [ONLINE, "aaaaaaaa1", "Mini", "MINI.local"] {
            let picked = pick_machine(wanted, &machines, &local()).unwrap();
            assert_eq!(picked.device.as_str(), ONLINE, "{wanted}");
        }
    }
}
