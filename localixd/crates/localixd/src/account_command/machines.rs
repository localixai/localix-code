//! `localixd machines [--json]`: the account's other machines online that its trust log holds
//! (`docs/trust.md`), each reached by `localixd acp --machine <id>`. Only a running `serve` holds
//! the relay's token and the log, so it goes through it.

use std::path::Path;

use localixd_contracts::ext::machines::{AccountMachine, MachinesListResult};
use localixd_core::AccountAsk;

use super::way::Way;
use super::{parse, say};

/// What is said when no `serve` runs.
const NO_SERVE: &str = "the account's machines are reached through localixd serve, which is not running: start it: \
     localixd serve";

async fn serve(home: &Path) -> Result<Way, String> {
    Way::serve(home).await?.ok_or_else(|| NO_SERVE.to_owned())
}

/// `localixd machines`: one line per machine, or the list as JSON.
pub(super) async fn list(home: &Path, json: bool) -> Result<(), String> {
    let mut way = serve(home).await?;
    let listed = way.call(AccountAsk::Machines).await?;
    if json {
        say(&listed.to_string());
        return Ok(());
    }
    let listed: MachinesListResult = parse(listed)?;
    if listed.machines.is_empty() {
        say("No other machine of this account is online.");
    }
    for machine in &listed.machines {
        say(&line(machine));
    }
    Ok(())
}

/// One machine as `localixd machines` says it.
fn line(machine: &AccountMachine) -> String {
    format!(
        "{}  {} ({}, localixd {})",
        machine.device, machine.name, machine.hostname, machine.version
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use localixd_contracts::ext::machines::MachineId;

    #[test]
    fn a_machine_is_one_line() {
        let machine = AccountMachine {
            device: MachineId::try_from("0123456789abcdef0123456789abcdef".to_owned()).unwrap(),
            name: "Studio".to_owned(),
            hostname: "studio.local".to_owned(),
            version: "0.9.0".to_owned(),
            since: None,
        };
        assert_eq!(
            line(&machine),
            "0123456789abcdef0123456789abcdef  Studio (studio.local, localixd 0.9.0)"
        );
    }
}
