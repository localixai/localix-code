//! A server's agents made ready, on the phone: each agent installed with the ACP adapter localixd
//! runs it through, at the version localixd's registry lists (read again with localixd's own
//! command when the kept one is missing or old), and before a start, localixd's list of harnesses
//! read once to see that it can run every agent chosen. The decisions are [`ready`]'s.

use std::fs;
use std::io;
use std::time::SystemTime;

use super::files::{env, layout};
use super::manager::Manager;
use super::plan::Agent;
use super::proot;
use super::ready::{self, LIST, READ_REGISTRY, REGISTRY};
use super::run::{Teller, shell};
use super::serve;

/// Installs `agent` and its adapter, then reads what the server holds again.
pub(super) fn install(
    manager: &Manager,
    id: &str,
    agent: Agent,
    teller: &mut Teller<'_>,
) -> io::Result<()> {
    let version = match ready::adapter(agent) {
        Some(_) => adapter_version(manager, id, agent, teller)?,
        None => None,
    };
    let with = match (ready::adapter(agent), &version) {
        (Some(_), Some(version)) => format!(" with its ACP adapter {version}"),
        (Some(_), None) => " with its ACP adapter".to_owned(),
        (None, _) => String::new(),
    };
    teller.tell(None, &format!("Installing {}{with}", agent.label()));
    shell(
        manager,
        id,
        &ready::install_line(agent, version.as_deref()),
        teller,
    )?;
    let dir = manager.shelf.dir(id);
    super::held::agents(&dir, &manager.shelf.root(id)).map(drop)
}

/// The version localixd's registry lists for `agent`'s adapter, the registry read again first when
/// the kept one is missing or old; none when it lists none (npm's newest is taken then, and
/// localixd brings it to the registry's at its start).
fn adapter_version(
    manager: &Manager,
    id: &str,
    agent: Agent,
    teller: &mut Teller<'_>,
) -> io::Result<Option<String>> {
    let kept = manager.shelf.root(id).join(REGISTRY);
    let written = fs::metadata(&kept).and_then(|file| file.modified()).ok();
    if !ready::registry_fresh(written, SystemTime::now()) {
        teller.tell(None, "Reading the agents' registry");
        quiet(manager, id, READ_REGISTRY)?;
    }
    let text = fs::read_to_string(&kept).unwrap_or_default();
    Ok(ready::registry_version(&text, ready::harness(agent)))
}

/// Reads localixd's list of harnesses once and fails with why unless it can run every agent the
/// server was given.
pub(super) fn check(manager: &Manager, id: &str, teller: &mut Teller<'_>) -> io::Result<()> {
    let record = manager
        .shelf
        .read(id)
        .ok_or_else(|| io::Error::other("no such server"))?;
    let agents: Vec<Agent> = record.agents.iter().copied().collect();
    let names: Vec<&str> = agents.iter().map(|agent| agent.label()).collect();
    teller.tell(None, &format!("Asking localixd for {}", names.join(", ")));
    let said = quiet(manager, id, LIST)?.join("\n");
    ready::unready(&said, &agents).map_err(io::Error::other)
}

/// Runs a shell line in the server without telling its lines (a list, not progress); a failure
/// says its last line.
fn quiet(manager: &Manager, id: &str, line: &str) -> io::Result<Vec<String>> {
    let command = proot::command(
        &layout(manager, id)?,
        &env(manager, id),
        &proot::shell(line),
    );
    let ran = serve::run(&command, &mut |_| {})?;
    if ran.status.success() {
        Ok(ran.said)
    } else {
        Err(io::Error::other(ran.last()))
    }
}
