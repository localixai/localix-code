//! A definition checked against the machine: which commands it needs are found and at what version,
//! the exact argv and environment to start it with, and where it keeps its sessions. The machine is
//! facts found beforehand (`probe`, run by the adapters), so resolving reads no disk and starts no
//! process (P1).
//!
//! The resolved harness is what the core runs sessions in; like the definition, it moves into
//! `localixd-contracts` with the wave that gives the core harnesses.

use std::cmp::Ordering;
use std::collections::BTreeMap;

use localixd_harness::definition::{Argv, HarnessDefinition, Version};

use crate::environment::harness_environment;
use crate::error::MergeError;
use crate::merge::{Sources, merge_sourced};
use crate::path;

mod resolved;

pub use resolved::{CheckedCommand, HarnessInfo, HarnessState, ResolvedHarness};

/// The machine as resolving reads it: the daemon's environment, the person's home and the base
/// set of it every harness is given (data from the composition root, which knows how this
/// system names them: R6), where each command asked for was found (absent: not found), and what
/// each version call printed.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Machine {
    /// The daemon's environment.
    pub env: BTreeMap<String, String>,
    /// The person's home, as the system names it; none or empty, no home is known.
    pub home: Option<String>,
    /// The names of `env` every harness is given (a trailing `*` is a prefix).
    pub base: &'static [&'static str],
    /// Each command found, by the name a definition gives it, at its absolute path.
    pub found: BTreeMap<String, String>,
    /// The version each `(path, args)` printed, when it printed one.
    pub versions: BTreeMap<(String, Vec<String>), Version>,
}

/// Two numbers written in decimal digits compared as numbers, however long.
fn digits_order(a: &str, b: &str) -> Ordering {
    let (a, b) = (a.trim_start_matches('0'), b.trim_start_matches('0'));
    a.len().cmp(&b.len()).then_with(|| a.cmp(b))
}

/// Whether `found` is older than `tested`, by major, minor and patch.
#[must_use]
pub fn older(found: &Version, tested: &Version) -> bool {
    let parts = found.as_str().split('.').zip(tested.as_str().split('.'));
    for (a, b) in parts {
        match digits_order(a, b) {
            Ordering::Less => return true,
            Ordering::Greater => return false,
            Ordering::Equal => {}
        }
    }
    false
}

/// The folder a harness keeps its sessions in, as its definition names it, made absolute.
fn sessions_dir(
    definition: &HarnessDefinition,
    env: &BTreeMap<String, String>,
    home: Option<&String>,
) -> Option<String> {
    let at = definition.sessions_at.as_ref()?;
    let home = home.filter(|home| !home.is_empty());
    let named = at
        .env
        .as_ref()
        .and_then(|variable| env.get(variable.as_str()));
    // A relative folder in the variable is not where the harness looks either: its home is.
    let base = match (named, at.home.as_str().strip_prefix('~'), home) {
        (Some(named), _, _) if path::is_absolute(named) => named.clone(),
        (_, Some(rest), Some(home)) => path::join(&[home, rest]),
        _ => at.home.as_str().to_owned(),
    };
    if !path::is_absolute(&base) {
        return None;
    }
    Some(match &at.under {
        None => base,
        Some(under) => path::join(&[&base, under.as_str()]),
    })
}

/// A definition checked against the machine: found commands, versions, the exact environment.
#[must_use]
pub fn resolve_harness(definition: &HarnessDefinition, machine: &Machine) -> ResolvedHarness {
    let pass_env = definition.pass_env.as_deref().unwrap_or_default();
    let mut env = harness_environment(&machine.env, machine.base, pass_env);
    let mut set_env = BTreeMap::new();
    for (name, value) in definition.env.iter().flatten() {
        set_env.insert(name.to_string(), value.clone());
    }
    let binding = bind(definition, machine, &mut set_env);
    let mut state = match &binding {
        Binding::Missing(command) => HarnessState::Missing {
            command: command.clone(),
        },
        Binding::Bound | Binding::Unbound => HarnessState::Ready,
    };
    env.extend(set_env.clone());
    let mut found: BTreeMap<&str, &Version> = BTreeMap::new();
    for need in definition.requires.iter().flatten() {
        if matches!(state, HarnessState::Missing { .. }) {
            break;
        }
        let Some(path) = machine.found.get(need.command.as_str()) else {
            state = HarnessState::Missing {
                command: need.command.to_string(),
            };
            break;
        };
        let Some(tested) = &need.tested else {
            continue;
        };
        let args = need
            .version_args
            .clone()
            .unwrap_or_else(|| vec!["--version".to_owned()]);
        let Some(version) = machine.versions.get(&(path.clone(), args)) else {
            continue;
        };
        found.insert(need.command.as_str(), version);
        if older(version, tested) {
            state = HarnessState::Outdated {
                command: need.command.to_string(),
                found: version.clone(),
                tested: tested.clone(),
            };
        }
    }
    let checked = checked_command(definition, &state, &found);
    // A sign-in's variant runs only where the command's version found meets its least.
    let at = checked.as_ref().and_then(|checked| checked.found.as_ref());
    let sign_in = (definition.sign_in.as_ref())
        .map(|rules| rules.items().iter().map(|rule| rule.at(at)).collect());
    ResolvedHarness {
        info: HarnessInfo {
            id: definition.id.clone(),
            name: definition.name.clone(),
            description: definition.description.clone(),
            icon: definition.icon.clone(),
        },
        checked,
        state,
        argv: definition.argv.clone(),
        terminal: if binding == Binding::Unbound {
            own_terminal(definition)
        } else {
            definition.terminal.clone()
        },
        env,
        set_env,
        source: None,
        removable: false,
        subagents: definition.subagents.clone(),
        turns: definition.turns.clone(),
        limits: definition.limits.clone(),
        sign_in,
        unguarded_modes: definition
            .unguarded_modes
            .as_ref()
            .map(|modes| modes.items().to_vec()),
        sessions_dir: sessions_dir(definition, &machine.env, machine.home.as_ref()),
    }
}

/// How the commands a harness binds stand on this machine.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Binding {
    /// Each is found, and its variable set (or it binds none).
    Bound,
    /// One is not found, and the harness runs the copy it carries (`own`), unbound.
    Unbound,
    /// This one is not found, and the harness carries no copy.
    Missing(String),
}

/// Sets each variable `definition` binds to its command's path in `set_env`, and says how they
/// stand: a command not found leaves the harness unbound when it carries its own copy, else
/// missing.
fn bind(
    definition: &HarnessDefinition,
    machine: &Machine,
    set_env: &mut BTreeMap<String, String>,
) -> Binding {
    let mut binding = Binding::Bound;
    for (variable, command) in definition.bind.iter().flatten() {
        match machine.found.get(command.as_str()) {
            Some(path) => drop(set_env.insert(variable.to_string(), path.clone())),
            None if definition.own.is_some() => binding = Binding::Unbound,
            None => return Binding::Missing(command.to_string()),
        }
    }
    binding
}

/// The terminal of a harness that runs the copy it carries: its argv with `own` after it.
fn own_terminal(definition: &HarnessDefinition) -> Option<Argv> {
    let own = definition.own.as_deref().unwrap_or_default();
    let argv: Vec<_> = definition.argv.args().iter().chain(own).cloned().collect();
    Argv::try_from(argv).ok()
}

/// The command that decided the state (the one missing or too old, else the first needed), with
/// the version found and the definition's hints for it.
fn checked_command(
    definition: &HarnessDefinition,
    state: &HarnessState,
    found: &BTreeMap<&str, &Version>,
) -> Option<CheckedCommand> {
    let requires = definition.requires.as_deref().unwrap_or_default();
    let command = match state {
        HarnessState::Missing { command } | HarnessState::Outdated { command, .. } => {
            command.clone()
        }
        HarnessState::Ready | HarnessState::Unsupported { .. } => {
            requires.first()?.command.to_string()
        }
    };
    let need = requires
        .iter()
        .find(|need| need.command.as_str() == command);
    Some(CheckedCommand {
        found: found
            .get(command.as_str())
            .map(|version| (*version).clone()),
        tested: need.and_then(|need| need.tested.clone()),
        install: need.and_then(|need| need.install.clone()),
        upgrade: need.and_then(|need| need.upgrade.clone()),
        url: need.and_then(|need| need.url.clone()),
        command,
    })
}

/// Every harness of the four sources merged, each checked against the machine with its source.
///
/// # Errors
/// As [`merge_sourced`].
pub fn resolve_harnesses(
    sources: Sources<'_>,
    machine: &Machine,
) -> Result<Vec<ResolvedHarness>, MergeError> {
    Ok(merge_sourced(sources)?
        .into_iter()
        .map(|sourced| ResolvedHarness {
            source: Some(sourced.source),
            removable: sourced.removable,
            ..resolve_harness(&sourced.definition, machine)
        })
        .collect())
}
