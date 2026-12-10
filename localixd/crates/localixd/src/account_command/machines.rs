//! `localixd machines [--json]` and `machines pair <device> <code>`: the account's other machines
//! as the relay lists them, and one paired by the code its `localixd devices add` showed. Only a
//! running `serve` holds the relay's token and this machine's keys, so both go through it.

use std::fmt::Write as _;
use std::path::Path;

use localixd_contracts::ext::machines::{
    AccountMachine, MachineId, MachinesListResult, MachinesPairResult,
};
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
    let mut text = format!(
        "{}  {} ({}, localixd {})",
        machine.device, machine.name, machine.hostname, machine.version
    );
    let _infallible = write!(
        text,
        "  {}",
        if machine.paired {
            "paired"
        } else {
            "not paired"
        }
    );
    text
}

/// `localixd machines pair <device> <code>`.
pub(super) async fn pair(home: &Path, device: &str, code: &str) -> Result<(), String> {
    let device = MachineId::try_from(device.to_owned()).map_err(|_not| {
        format!("{device} is not a device id: 32 lower-case hex characters, as localixd machines lists them")
    })?;
    let mut way = serve(home).await?;
    let call = AccountAsk::Pair {
        device: device.clone(),
        code: code.to_owned(),
    };
    let paired: MachinesPairResult = parse(way.call(call).await?)?;
    say(&format!("Paired with {device}."));
    say(&format!(
        "Its key: {} (localixd identity on it shows the same).",
        paired.fingerprint
    ));
    say(&format!("localixd acp --machine {device} reaches it now."));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_machine_is_one_line_with_whether_it_is_paired() {
        let machine = AccountMachine {
            device: MachineId::try_from("0123456789abcdef0123456789abcdef".to_owned()).unwrap(),
            name: "Studio".to_owned(),
            hostname: "studio.local".to_owned(),
            version: "0.9.0".to_owned(),
            since: None,
            paired: true,
        };
        assert_eq!(
            line(&machine),
            "0123456789abcdef0123456789abcdef  Studio (studio.local, localixd 0.9.0)  paired"
        );
    }
}
