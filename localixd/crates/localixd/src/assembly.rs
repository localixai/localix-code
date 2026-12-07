//! The core assembled from what the daemon read at its start: what `daemon.toml` gives it (how
//! long a harness process nothing uses keeps running, how many terminals may be open and the
//! history each keeps), the models the person starred, and the shell a `shell` terminal runs.

use std::collections::BTreeMap;

use localixd_config::daemon::{DaemonSettings, IdleMinutes};
use localixd_contracts::ext::models::ModelValue;
use localixd_core::terminals::TerminalLimits;
use localixd_core::{Boot, Core, Launch};
use localixd_os::{Native, Places as _};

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

/// The core over what was read at boot: the models the person starred, the terminals' limits
/// `daemon.toml` gives, the shell a terminal of the shell source runs, and the person's home in
/// the daemon's environment `env`, where a terminal named no folder starts (the system's,
/// `localixd_os::Places::home`, R6).
pub(crate) fn core(
    started: Boot,
    kept: (Vec<ModelValue>, TerminalLimits),
    shell: Launch,
    env: &BTreeMap<String, String>,
) -> Core {
    let (favorites, limits) = kept;
    Core::new(started)
        .with_favorites(favorites)
        .with_terminal_limits(limits)
        .with_shell(Some(shell))
        .with_home(Native::home(env).map(str::to_owned))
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
