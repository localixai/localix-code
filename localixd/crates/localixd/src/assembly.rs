//! The core assembled from what the daemon read at its start: what `daemon.toml` gives it (how
//! long a harness process nothing uses keeps running, how many terminals may be open and the
//! history each keeps), the models the person starred and the settings their clients keep, and
//! the shell a `shell` terminal runs; and what earlier runs learned of each harness.

use std::collections::BTreeMap;
use std::path::Path;

use localixd_config::daemon::{DaemonSettings, IdleMinutes};
use localixd_contracts::ids::HarnessId;
use localixd_contracts::store::{HarnessFacts, Store};
use localixd_core::terminals::TerminalLimits;
use localixd_core::{Boot, Core, HarnessEntry, Level, Log, Restart};
use localixd_os::{Native, Places as _};
use localixd_store::SqliteStore;

use crate::adapters::Adapters;
use crate::log::Logger;
use crate::store::Chosen;

/// `daemon.toml` for a daemon on stdio: `acp --embedded` and `acp`'s fallback serve exactly when
/// `serve` cannot, and `serve` refuses a file it cannot read, so here such a file is said in the
/// log and the defaults are used (a harness unused for `IDLE_MS` is stopped).
pub(crate) fn stdio_settings(home: &Path, log: Logger) -> DaemonSettings {
    crate::boot::daemon_settings(home).unwrap_or_else(|error| {
        log.write(
            &Log::new(Level::Warn, "daemon_toml.ignored")
                .with("file", home.join("daemon.toml").display())
                .with("error", error),
        );
        DaemonSettings::default()
    })
}

/// How long a harness process nothing holds keeps running, as `settings` say.
#[must_use]
pub fn harness_idle_ms(settings: &DaemonSettings) -> u64 {
    settings
        .harnesses
        .idle_minutes
        .map_or(localixd_core::harnesses::IDLE_MS, IdleMinutes::millis)
}

/// How many terminals may be open at once and the history each keeps: `daemon.toml`'s
/// `[terminals]` over the core's own.
#[must_use]
pub fn terminal_limits(settings: &DaemonSettings) -> TerminalLimits {
    let own = TerminalLimits::default();
    let table = settings.terminals;
    let size = |n: u32| usize::try_from(n).unwrap_or(usize::MAX);
    TerminalLimits {
        open: table.open.map_or(own.open, |n| size(n.into())),
        history_lines: (table.history_lines).map_or(own.history_lines, |n| size(n.into())),
        history_bytes: (table.history_mib).map_or(own.history_bytes, |n| {
            size(n.into()).saturating_mul(1 << 20)
        }),
    }
}

/// This machine's id, of the device key `serve` made or found (its one derivation,
/// `localixd_e2e::device::device_id`); none while there is none (`ai.localix/daemon.machine`).
fn machine(home: &Path) -> Option<localixd_contracts::ext::machines::MachineId> {
    let key = crate::identity::read_device(home).ok().flatten()?;
    localixd_contracts::ext::machines::MachineId::try_from(key.id()).ok()
}

/// The core over what was read at boot: the models the person starred, the settings and the
/// projects, the prompts that waited in their queues, the
/// terminals' limits `daemon.toml` gives, the shell a terminal of the shell source runs
/// (`crate::shell_marks`, from the daemon's environment `env` and its folder `home`), the
/// person's home in `env`, where a
/// terminal named no folder starts (the system's, `localixd_os::Places::home`, R6), and the MCP
/// bridge `adapters` start for it, through which a harness reaches a client's own servers
/// (`crate::mcp`), and whether it can restart (`crate::restart::plan`).
pub(crate) async fn core(
    (started, restart): (Boot, Restart),
    kept: (Chosen, TerminalLimits),
    (env, home, log): (&BTreeMap<String, String>, &Path, Logger),
    adapters: &mut Adapters,
) -> Core {
    let (chosen, limits) = kept;
    let shell = crate::shell_marks::shell(env, home, log);
    Core::new(started)
        .with_favorites(chosen.favorites)
        .with_prefs(chosen.prefs)
        .with_projects(chosen.projects)
        .with_work(chosen.work)
        .with_queues(chosen.queues, &chosen.let_in)
        .with_terminal_limits(limits)
        .with_shell(Some(shell))
        .with_home(Native::home(env).map(str::to_owned))
        .with_mcp_bridge(adapters.serve_mcp().await)
        .with_restart(restart)
        .on_machine(machine(home))
}

/// `boot` with the sessions the store keeps: the list, and the applications' own (LXD-062).
pub(crate) fn with_sessions(store: &SqliteStore, log: Logger, boot: Boot) -> Boot {
    Boot {
        listed: listed(store, log),
        leftover: leftover(store, log),
        asides: asides(store, log),
        ..boot
    }
}

/// The list as the store keeps it (`Store::listed`, D5, LXD-051); a store that cannot be read
/// gives an empty list, said in the log, and the sessions made from now on fill it.
fn listed(store: &SqliteStore, log: Logger) -> Vec<localixd_contracts::store::SessionRecord> {
    Store::listed(store).unwrap_or_else(|error| {
        log.write(&Log::new(Level::Warn, "store.list_unread").with("error", error));
        Vec::new()
    })
}

/// The system sessions a daemon that ended first left (`Store::leftover`, LXD-062); unread, they
/// stay in their harnesses until the next start.
fn leftover(store: &SqliteStore, log: Logger) -> Vec<localixd_contracts::store::SessionRecord> {
    Store::leftover(store).unwrap_or_else(|error| {
        log.write(&Log::new(Level::Warn, "store.leftover_unread").with("error", error));
        Vec::new()
    })
}

/// The applications' own dialogs (`Store::asides`, LXD-062). Unread, they are of no kind until the
/// next start: opened by whoever knows the id, and listed once written in.
fn asides(store: &SqliteStore, log: Logger) -> Vec<localixd_contracts::ids::SessionId> {
    Store::asides(store).unwrap_or_else(|error| {
        log.write(&Log::new(Level::Warn, "store.asides_unread").with("error", error));
        Vec::new()
    })
}

/// What earlier runs learned of each harness, read once at boot; a harness whose facts cannot be
/// read starts with none, said in the log.
pub(crate) fn remembered(
    store: &SqliteStore,
    harnesses: &[HarnessEntry],
    log: Logger,
) -> BTreeMap<HarnessId, HarnessFacts> {
    let mut facts = BTreeMap::new();
    for harness in harnesses.iter().map(|entry| &entry.summary.id) {
        match Store::facts(store, harness) {
            Ok(known) => {
                facts.insert(harness.clone(), known);
            }
            Err(error) => log.write(
                &Log::new(Level::Warn, "store.facts_unread")
                    .with("harness", harness.as_str())
                    .with("error", error),
            ),
        }
    }
    facts
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "test code")]
mod tests {
    use super::*;

    #[test]
    fn the_terminals_limits_are_the_files_over_the_cores_own() {
        let unset = DaemonSettings::parse("").unwrap();
        assert_eq!(terminal_limits(&unset), TerminalLimits::default());
        let text = "[terminals]\nopen = 3\nhistory_mib = 2\n";
        let set = terminal_limits(&DaemonSettings::parse(text).unwrap());
        assert_eq!(
            set,
            TerminalLimits {
                open: 3,
                history_bytes: 2 << 20,
                ..TerminalLimits::default()
            }
        );
    }
}
