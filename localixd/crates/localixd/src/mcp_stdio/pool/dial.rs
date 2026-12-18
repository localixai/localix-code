//! Dialing `localixd serve` (local and remote through the relay) and matching computer names or
//! device ids for `mcp_stdio/pool.rs`.

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::path::Path;

use localixd_contracts::ext::machine::MachineInfoResult;
use localixd_contracts::ext::machines::{AccountMachine, MachinesListResult};
use localixd_contracts::ext::projects::{ProjectsListResult, ProjectsOpenResult};
use localixd_mcp::text::{ProjectCandidate, match_project, resolve_path};
use localixd_transport::{CLIENT_MESSAGE_BYTES, Socket};
use serde_json::json;

use crate::log::Logger;

use super::super::client::ClientHandle;
use super::Target;

pub(super) async fn dial_local(
    home: &Path,
    env: &BTreeMap<String, String>,
    log: Logger,
) -> Result<Target, String> {
    let socket = home.join("daemon.sock");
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
    let socket = home.join("daemon.sock");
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

pub(super) fn pick_machine<'a>(
    wanted: &str,
    machines: &'a [AccountMachine],
    local: &MachineInfoResult,
) -> Result<&'a AccountMachine, String> {
    if let Some(exact) = machines.iter().find(|m| m.device.as_str() == wanted) {
        return Ok(exact);
    }
    let by_name: Vec<&AccountMachine> = machines
        .iter()
        .filter(|m| {
            m.name.eq_ignore_ascii_case(wanted)
                || m.hostname.eq_ignore_ascii_case(wanted)
                || (wanted.len() >= 8 && m.device.as_str().starts_with(wanted))
        })
        .collect();
    match by_name.as_slice() {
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

pub(super) async fn resolve_initial_dir(
    target: &Target,
    project: Option<String>,
    cwd: Option<String>,
) -> Result<(Option<String>, Option<String>), String> {
    let mut base = target.info.home.clone();
    let has_project = project.is_some();
    if let Some(project_query) = project {
        let list: ProjectsListResult = target
            .client
            .call_typed("_ai.localix/projects/list", json!({}))
            .await
            .map_err(|error| error.message)?;
        let candidates: Vec<ProjectCandidate> = list
            .projects
            .iter()
            .map(|p| ProjectCandidate {
                path: p.path.as_str().to_owned(),
                name: p.name.clone(),
            })
            .collect();
        let picked = match_project(&project_query, &candidates)?;
        base = Some(picked.path.clone());
    }
    let chosen = match cwd {
        Some(raw) => Some(resolve_path(
            &raw,
            base.as_deref(),
            target.info.home.as_deref(),
        )?),
        None => base.filter(|_| has_project),
    };
    let opened = match &chosen {
        Some(dir) => target
            .client
            .call_typed::<ProjectsOpenResult>("_ai.localix/projects/open", json!({ "path": dir }))
            .await
            .ok()
            .map(|result| result.project.path.as_str().to_owned()),
        None => None,
    };
    Ok((chosen, opened))
}
